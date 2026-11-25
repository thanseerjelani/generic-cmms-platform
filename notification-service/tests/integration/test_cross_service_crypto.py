"""Cross-service cryptographic compatibility and regression verification tests.

Verifies AES-256-GCM token encryption in main-backend interoperates seamlessly
with decryption in notification-service, ensuring strict AAD context binding,
key validation, tamper detection, and version guarding.
"""

from __future__ import annotations

import base64
import importlib.util
from pathlib import Path
from uuid import uuid4

import pytest

# Notification Service crypto imports
from app.core.crypto import (
    EncryptedTokenEnvelope as NotifEnvelope,
)
from app.core.crypto import (
    TokenDecryptionError,
    UnsupportedEnvelopeVersionError,
    decrypt_invitation_token,
    parse_encryption_key,
)

# Dynamically import Main Backend crypto module directly from its file path
# to guarantee true cross-service source file integration without sys.path collisions.
_BACKEND_CRYPTO_PATH = (
    Path(__file__).resolve().parents[3] / "main-backend" / "app" / "core" / "crypto.py"
)
_spec = importlib.util.spec_from_file_location("main_backend_crypto", _BACKEND_CRYPTO_PATH)
assert _spec is not None and _spec.loader is not None, "Failed to load main-backend crypto spec"
_backend_crypto = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_backend_crypto)

backend_encrypt_token = _backend_crypto.encrypt_invitation_token
BackendEnvelope = _backend_crypto.EncryptedTokenEnvelope


@pytest.fixture
def shared_key_bytes() -> bytes:
    """Generate a valid, synthetic 256-bit key."""
    raw_key = base64.b64encode(b"cross_service_test_key_32_bytes!").decode("ascii")
    return parse_encryption_key(raw_key)


def test_cross_service_aes_gcm_round_trip_success(shared_key_bytes: bytes) -> None:
    """1. Verify that Main Backend encrypted token decrypts in Notification Service identically."""
    synthetic_token = "synthetic_invitation_token_cross_service_probe_001"
    invitation_id = uuid4()
    event_id = uuid4()
    kid = "k1"
    purpose = "user_invitation"

    # Step 1: Encrypt using Main Backend utility
    backend_envelope = backend_encrypt_token(
        token=synthetic_token,
        key_bytes=shared_key_bytes,
        kid=kid,
        invitation_id=invitation_id,
        event_id=event_id,
        purpose=purpose,
    )
    assert isinstance(backend_envelope, BackendEnvelope)

    # Step 2: Pass exact serialized/dumped envelope to Notification Service utility
    notif_envelope = NotifEnvelope.model_validate(backend_envelope.model_dump())

    # Step 3: Decrypt with exact matching parameters
    decrypted_token = decrypt_invitation_token(
        envelope=notif_envelope,
        key_bytes=shared_key_bytes,
        expected_kid=kid,
        invitation_id=invitation_id,
        event_id=event_id,
        purpose=purpose,
    )

    # Step 4: Verify decrypted token is byte-for-byte identical to original
    assert decrypted_token == synthetic_token


def test_cross_service_different_invitation_id_fails(shared_key_bytes: bytes) -> None:
    """Verify different invitation ID in AAD fails authentication."""
    synthetic_token = "synthetic_probe_token"
    inv_id_1 = uuid4()
    inv_id_2 = uuid4()
    event_id = uuid4()

    envelope = backend_encrypt_token(
        token=synthetic_token,
        key_bytes=shared_key_bytes,
        invitation_id=inv_id_1,
        event_id=event_id,
    )

    with pytest.raises(TokenDecryptionError):
        decrypt_invitation_token(
            envelope=envelope.model_dump(),
            key_bytes=shared_key_bytes,
            invitation_id=inv_id_2,  # Mismatched invitation ID
            event_id=event_id,
        )


def test_cross_service_different_event_id_fails(shared_key_bytes: bytes) -> None:
    """Verify different event ID in AAD fails authentication."""
    synthetic_token = "synthetic_probe_token"
    inv_id = uuid4()
    event_id_1 = uuid4()
    event_id_2 = uuid4()

    envelope = backend_encrypt_token(
        token=synthetic_token,
        key_bytes=shared_key_bytes,
        invitation_id=inv_id,
        event_id=event_id_1,
    )

    with pytest.raises(TokenDecryptionError):
        decrypt_invitation_token(
            envelope=envelope.model_dump(),
            key_bytes=shared_key_bytes,
            invitation_id=inv_id,
            event_id=event_id_2,  # Mismatched event ID
        )


def test_cross_service_different_purpose_fails(shared_key_bytes: bytes) -> None:
    """Verify different purpose in AAD fails authentication."""
    synthetic_token = "synthetic_probe_token"
    inv_id = uuid4()
    event_id = uuid4()

    envelope = backend_encrypt_token(
        token=synthetic_token,
        key_bytes=shared_key_bytes,
        invitation_id=inv_id,
        event_id=event_id,
        purpose="user_invitation",
    )

    with pytest.raises(TokenDecryptionError):
        decrypt_invitation_token(
            envelope=envelope.model_dump(),
            key_bytes=shared_key_bytes,
            invitation_id=inv_id,
            event_id=event_id,
            purpose="password_reset",  # Mismatched purpose
        )


def test_cross_service_wrong_key_fails(shared_key_bytes: bytes) -> None:
    """Verify wrong decryption key fails authentication."""
    synthetic_token = "synthetic_probe_token"
    inv_id = uuid4()
    event_id = uuid4()
    wrong_key = parse_encryption_key(base64.b64encode(b"wrong_secret_key_32_bytes_pad_01").decode())

    envelope = backend_encrypt_token(
        token=synthetic_token,
        key_bytes=shared_key_bytes,
        invitation_id=inv_id,
        event_id=event_id,
    )

    with pytest.raises(TokenDecryptionError):
        decrypt_invitation_token(
            envelope=envelope.model_dump(),
            key_bytes=wrong_key,
            invitation_id=inv_id,
            event_id=event_id,
        )


def test_cross_service_tampered_ciphertext_fails(shared_key_bytes: bytes) -> None:
    """Verify tampered ciphertext or authentication tag fails authentication."""
    synthetic_token = "synthetic_probe_token"
    inv_id = uuid4()
    event_id = uuid4()

    envelope = backend_encrypt_token(
        token=synthetic_token,
        key_bytes=shared_key_bytes,
        invitation_id=inv_id,
        event_id=event_id,
    )

    # Tamper with single byte of ciphertext
    ct_bytes = bytearray(base64.b64decode(envelope.ciphertext))
    ct_bytes[0] ^= 0x01
    tampered_env = envelope.model_copy(
        update={"ciphertext": base64.b64encode(bytes(ct_bytes)).decode("ascii")}
    )

    with pytest.raises(TokenDecryptionError):
        decrypt_invitation_token(
            envelope=tampered_env.model_dump(),
            key_bytes=shared_key_bytes,
            invitation_id=inv_id,
            event_id=event_id,
        )


def test_cross_service_unsupported_version_fails_safely(shared_key_bytes: bytes) -> None:
    """Verify unsupported envelope version raises UnsupportedEnvelopeVersionError safely."""
    synthetic_token = "synthetic_probe_token"
    inv_id = uuid4()
    event_id = uuid4()

    envelope = backend_encrypt_token(
        token=synthetic_token,
        key_bytes=shared_key_bytes,
        invitation_id=inv_id,
        event_id=event_id,
    )

    # Mutate version to unsupported version 99
    unsupported_dict = envelope.model_dump()
    unsupported_dict["version"] = 99

    with pytest.raises(UnsupportedEnvelopeVersionError) as exc_info:
        decrypt_invitation_token(
            envelope=unsupported_dict,
            key_bytes=shared_key_bytes,
            invitation_id=inv_id,
            event_id=event_id,
        )
    assert "version 99" in str(exc_info.value)

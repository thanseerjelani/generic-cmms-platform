"""Unit tests for AES-256-GCM decryption and token envelope management in Notification Service."""

from __future__ import annotations

import base64
import secrets
from uuid import uuid4

import pytest

from app.core.crypto import (
    EncryptedTokenEnvelope,
    InvalidKeyError,
    TokenDecryptionError,
    UnsupportedEnvelopeVersionError,
    decrypt_invitation_token,
    encrypt_invitation_token,
    resolve_decryption_key,
)


def _generate_test_key() -> bytes:
    return secrets.token_bytes(32)


def test_notification_crypto_round_trip() -> None:
    key = _generate_test_key()
    token = "opaque_invite_token_xyz987"
    inv_id = uuid4()
    evt_id = uuid4()

    envelope = encrypt_invitation_token(
        token=token,
        key_bytes=key,
        kid="k1",
        invitation_id=inv_id,
        event_id=evt_id,
        purpose="user_invitation",
    )

    decrypted = decrypt_invitation_token(
        envelope=envelope,
        key_bytes=key,
        expected_kid="k1",
        invitation_id=inv_id,
        event_id=evt_id,
        purpose="user_invitation",
    )
    assert decrypted == token


def test_notification_crypto_tampered_ciphertext_rejected() -> None:
    key = _generate_test_key()
    token = "test_token"
    inv_id = uuid4()
    env = encrypt_invitation_token(token, key, invitation_id=inv_id)

    raw_ct = bytearray(base64.b64decode(env.ciphertext))
    raw_ct[0] ^= 0x01
    tampered_ct = base64.b64encode(raw_ct).decode("ascii")

    tampered_env = EncryptedTokenEnvelope(
        version=env.version,
        kid=env.kid,
        nonce=env.nonce,
        ciphertext=tampered_ct,
    )

    with pytest.raises(TokenDecryptionError):
        decrypt_invitation_token(tampered_env, key, invitation_id=inv_id)


def test_notification_crypto_wrong_key_rejected() -> None:
    key1 = _generate_test_key()
    key2 = _generate_test_key()
    token = "test_token"
    inv_id = uuid4()
    env = encrypt_invitation_token(token, key1, invitation_id=inv_id)

    with pytest.raises(TokenDecryptionError):
        decrypt_invitation_token(env, key2, invitation_id=inv_id)


def test_notification_crypto_wrong_aad_rejected() -> None:
    key = _generate_test_key()
    token = "test_token"
    inv_id_1 = uuid4()
    inv_id_2 = uuid4()
    env = encrypt_invitation_token(token, key, invitation_id=inv_id_1)

    with pytest.raises(TokenDecryptionError):
        decrypt_invitation_token(env, key, invitation_id=inv_id_2)


def test_notification_crypto_unsupported_version_rejected() -> None:
    key = _generate_test_key()
    env = EncryptedTokenEnvelope(
        version=2,
        kid="k1",
        nonce=base64.b64encode(b"0" * 12).decode("ascii"),
        ciphertext=base64.b64encode(b"0" * 32).decode("ascii"),
    )

    with pytest.raises(UnsupportedEnvelopeVersionError):
        decrypt_invitation_token(env, key)


def test_notification_crypto_dict_input_support() -> None:
    key = _generate_test_key()
    token = "dict_token_123"
    inv_id = uuid4()
    env = encrypt_invitation_token(token, key, invitation_id=inv_id)
    env_dict = env.model_dump()

    decrypted = decrypt_invitation_token(env_dict, key, invitation_id=inv_id)
    assert decrypted == token


def test_resolve_decryption_key_active_and_keyring() -> None:
    key_primary = _generate_test_key()
    key_old = _generate_test_key()
    keyring = {"k_old": key_old}

    # 1. Active key resolution
    resolved_active = resolve_decryption_key(
        kid="k1",
        primary_key_bytes=key_primary,
        active_kid="k1",
        keyring=keyring,
    )
    assert resolved_active == key_primary

    # 2. Keyring key resolution
    resolved_old = resolve_decryption_key(
        kid="k_old",
        primary_key_bytes=key_primary,
        active_kid="k1",
        keyring=keyring,
    )
    assert resolved_old == key_old

    # 3. Unknown key resolution raises InvalidKeyError
    err_pattern = "No decryption key available for key identifier 'k_unknown'"
    with pytest.raises(InvalidKeyError, match=err_pattern):
        resolve_decryption_key(
            kid="k_unknown",
            primary_key_bytes=key_primary,
            active_kid="k1",
            keyring=keyring,
        )

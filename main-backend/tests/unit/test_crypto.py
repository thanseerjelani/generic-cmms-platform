"""Unit tests for AES-256-GCM token encryption and envelope management."""

from __future__ import annotations

import base64
import secrets
from uuid import uuid4

import pytest

from app.core.crypto import (
    CryptoError,
    EncryptedTokenEnvelope,
    InvalidKeyError,
    TokenDecryptionError,
    UnsupportedEnvelopeVersionError,
    decrypt_invitation_token,
    encrypt_invitation_token,
    parse_encryption_key,
)


def _generate_test_key() -> bytes:
    return secrets.token_bytes(32)


def test_key_parsing_valid_base64_and_hex() -> None:
    raw_bytes = _generate_test_key()
    b64_key = base64.b64encode(raw_bytes).decode("ascii")
    hex_key = raw_bytes.hex()

    parsed_from_bytes = parse_encryption_key(raw_bytes)
    assert parsed_from_bytes == raw_bytes

    parsed_from_b64 = parse_encryption_key(b64_key)
    assert parsed_from_b64 == raw_bytes

    parsed_from_hex = parse_encryption_key(hex_key)
    assert parsed_from_hex == raw_bytes


def test_key_parsing_invalid_length_or_corrupt() -> None:
    # 16-byte key (too short for AES-256)
    short_key = base64.b64encode(b"0" * 16).decode("ascii")
    with pytest.raises(InvalidKeyError):
        parse_encryption_key(short_key)

    # Empty string
    with pytest.raises(InvalidKeyError):
        parse_encryption_key("")

    # Corrupt string
    with pytest.raises(InvalidKeyError):
        parse_encryption_key("not-a-valid-key-at-all!!")


def test_encryption_decryption_round_trip() -> None:
    key = _generate_test_key()
    token = "sec_inv_" + secrets.token_urlsafe(32)
    invitation_id = uuid4()
    event_id = uuid4()

    envelope = encrypt_invitation_token(
        token=token,
        key_bytes=key,
        kid="k1",
        invitation_id=invitation_id,
        event_id=event_id,
        purpose="user_invitation",
    )

    assert envelope.version == 1
    assert envelope.kid == "k1"
    assert token not in envelope.ciphertext
    assert token not in envelope.nonce

    # Decrypt with matching context
    decrypted = decrypt_invitation_token(
        envelope=envelope,
        key_bytes=key,
        expected_kid="k1",
        invitation_id=invitation_id,
        event_id=event_id,
        purpose="user_invitation",
    )
    assert decrypted == token


def test_encryption_uses_unique_nonce_per_encryption() -> None:
    key = _generate_test_key()
    token = "constant_token_12345"
    invitation_id = uuid4()
    event_id = uuid4()

    env1 = encrypt_invitation_token(token, key, invitation_id=invitation_id, event_id=event_id)
    env2 = encrypt_invitation_token(token, key, invitation_id=invitation_id, event_id=event_id)

    # Nonces must be strictly distinct
    assert env1.nonce != env2.nonce
    # Ciphertexts must be distinct despite identical plaintext
    assert env1.ciphertext != env2.ciphertext

    # Both decrypt correctly
    res1 = decrypt_invitation_token(env1, key, invitation_id=invitation_id, event_id=event_id)
    assert res1 == token
    res2 = decrypt_invitation_token(env2, key, invitation_id=invitation_id, event_id=event_id)
    assert res2 == token


def test_tampered_ciphertext_fails_authentication() -> None:
    key = _generate_test_key()
    token = "secret_opaque_token"
    inv_id = uuid4()
    env = encrypt_invitation_token(token, key, invitation_id=inv_id)

    # Tamper with ciphertext by altering a single byte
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


def test_tampered_nonce_fails_authentication() -> None:
    key = _generate_test_key()
    token = "secret_opaque_token"
    inv_id = uuid4()
    env = encrypt_invitation_token(token, key, invitation_id=inv_id)

    raw_nonce = bytearray(base64.b64decode(env.nonce))
    raw_nonce[0] ^= 0xFF
    tampered_nonce = base64.b64encode(raw_nonce).decode("ascii")

    tampered_env = EncryptedTokenEnvelope(
        version=env.version,
        kid=env.kid,
        nonce=tampered_nonce,
        ciphertext=env.ciphertext,
    )

    with pytest.raises(TokenDecryptionError):
        decrypt_invitation_token(tampered_env, key, invitation_id=inv_id)


def test_decryption_with_wrong_key_fails() -> None:
    key1 = _generate_test_key()
    key2 = _generate_test_key()
    token = "sensitive_token_payload"
    inv_id = uuid4()

    env = encrypt_invitation_token(token, key1, invitation_id=inv_id)

    with pytest.raises(TokenDecryptionError):
        decrypt_invitation_token(env, key2, invitation_id=inv_id)


def test_decryption_with_wrong_aad_fails() -> None:
    key = _generate_test_key()
    token = "sensitive_token_payload"
    inv_id_1 = uuid4()
    inv_id_2 = uuid4()

    env = encrypt_invitation_token(token, key, invitation_id=inv_id_1, purpose="user_invitation")

    # Mismatched invitation_id in AAD
    with pytest.raises(TokenDecryptionError):
        decrypt_invitation_token(env, key, invitation_id=inv_id_2, purpose="user_invitation")

    # Mismatched purpose in AAD
    with pytest.raises(TokenDecryptionError):
        decrypt_invitation_token(env, key, invitation_id=inv_id_1, purpose="wrong_purpose")


def test_unsupported_envelope_version_rejected() -> None:
    key = _generate_test_key()
    env = EncryptedTokenEnvelope(
        version=99,
        kid="k1",
        nonce=base64.b64encode(b"0" * 12).decode("ascii"),
        ciphertext=base64.b64encode(b"0" * 32).decode("ascii"),
    )

    with pytest.raises(UnsupportedEnvelopeVersionError):
        decrypt_invitation_token(env, key)


def test_mismatched_key_id_rejected() -> None:
    key = _generate_test_key()
    token = "opaque_token"
    env = encrypt_invitation_token(token, key, kid="k1")

    with pytest.raises(InvalidKeyError):
        decrypt_invitation_token(env, key, expected_kid="k2")


def test_empty_token_encryption_rejected() -> None:
    key = _generate_test_key()
    with pytest.raises(CryptoError):
        encrypt_invitation_token("", key)

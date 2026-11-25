"""AES-256-GCM authenticated encryption and token envelope management.

Used for confidential, tamper-proof handoff of sensitive tokens (e.g. invitation tokens)
across service boundaries via asynchronous event messaging.

Invariants:
1. Always uses AES-256-GCM with a cryptographically secure, unique 12-byte nonce per encryption.
2. Authenticates associated data (AAD) tying the ciphertext cryptographically to specific
   entity context (e.g. invitation ID, event ID, and purpose) to prevent cross-event or
   cross-entity substitution and relocation attacks.
   NOTE: AAD enforces cryptographic context binding and integrity. Event deduplication is
   handled by inbox/fingerprint idempotency, while token expiration, revocation, and
   supersession are enforced by domain-level verification.
3. Produces a versioned, portable JSON-serializable envelope.
4. Plaintext tokens are NEVER stored in the envelope, database, or logs.
"""

from __future__ import annotations

import base64
import logging
import secrets
from typing import Any
from uuid import UUID

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from pydantic import BaseModel, ConfigDict, Field

logger = logging.getLogger(__name__)


class CryptoError(Exception):
    """Base exception for cryptographic operations."""


class TokenDecryptionError(CryptoError):
    """Raised when ciphertext authentication tag verification fails or data is corrupt."""


class UnsupportedEnvelopeVersionError(CryptoError):
    """Raised when an encrypted envelope has an unsupported version."""


class InvalidKeyError(CryptoError):
    """Raised when key material has invalid length or encoding."""


class EncryptedTokenEnvelope(BaseModel):
    """Versioned, tamper-proof envelope containing AES-256-GCM ciphertext and metadata."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    version: int = Field(default=1, description="Envelope schema version.")
    kid: str = Field(default="k1", description="Key identifier used for encryption.")
    nonce: str = Field(description="Base64-encoded 96-bit (12-byte) initialization vector.")
    ciphertext: str = Field(
        description="Base64-encoded ciphertext with appended 16-byte authentication tag."
    )


def parse_encryption_key(raw_key: str | bytes) -> bytes:
    """Parse and strictly validate a 256-bit (32-byte) key from base64 or hex.

    Returns:
        32 raw bytes suitable for AES-256.

    Raises:
        InvalidKeyError: If key cannot be decoded or is not exactly 32 bytes.
    """
    if isinstance(raw_key, bytes):
        if len(raw_key) != 32:
            raise InvalidKeyError(
                f"Encryption key must be exactly 32 bytes (256 bits), got {len(raw_key)} bytes."
            )
        return raw_key

    cleaned = raw_key.strip()
    if not cleaned:
        raise InvalidKeyError("Encryption key cannot be empty.")

    # Try base64 decoding
    try:
        decoded = base64.b64decode(cleaned, validate=True)
        if len(decoded) == 32:
            return decoded
    except Exception:
        pass

    # Try hex decoding
    try:
        decoded = bytes.fromhex(cleaned)
        if len(decoded) == 32:
            return decoded
    except Exception:
        pass

    raise InvalidKeyError(
        "Invalid key encoding: key must be exactly 256 bits (32 bytes) encoded as base64 or hex."
    )


def build_invitation_aad(
    invitation_id: UUID | str | None = None,
    event_id: UUID | str | None = None,
    purpose: str = "user_invitation",
) -> bytes:
    """Construct deterministic authenticated associated data (AAD) for invitation tokens.

    Cryptographically binds the ciphertext to the specific invitation ID, event ID,
    and business purpose to prevent context tampering and substitution attacks.
    Note: Transport replay prevention is provided by inbox event deduplication, and
    business-level invitation reuse prevention is provided by status/expiration checks.
    """
    inv_str = str(invitation_id) if invitation_id else ""
    evt_str = str(event_id) if event_id else ""
    return (
        f"maintops:token_handoff:v1:purpose:{purpose}:invitation:{inv_str}:event:{evt_str}".encode()
    )


def encrypt_invitation_token(
    token: str,
    key_bytes: bytes,
    kid: str = "k1",
    invitation_id: UUID | str | None = None,
    event_id: UUID | str | None = None,
    purpose: str = "user_invitation",
) -> EncryptedTokenEnvelope:
    """Encrypt an invitation token with AES-256-GCM.

    Args:
        token: Plaintext token string.
        key_bytes: Exactly 32 bytes of key material.
        kid: Key identifier to stamp on the envelope.
        invitation_id: Optional invitation UUID for AAD context binding.
        event_id: Optional event UUID for AAD context binding.
        purpose: Domain purpose string bound to AAD.

    Returns:
        EncryptedTokenEnvelope with base64-encoded nonce and ciphertext+tag.
    """
    if len(key_bytes) != 32:
        raise InvalidKeyError(f"AES-256 requires a 32-byte key, got {len(key_bytes)} bytes.")
    if not token:
        raise CryptoError("Cannot encrypt an empty token.")

    # 96-bit unique nonce per encryption
    nonce = secrets.token_bytes(12)
    aad = build_invitation_aad(invitation_id=invitation_id, event_id=event_id, purpose=purpose)

    aesgcm = AESGCM(key_bytes)
    # encrypt returns ciphertext with appended 16-byte tag
    ciphertext_with_tag = aesgcm.encrypt(nonce, token.encode("utf-8"), aad)

    return EncryptedTokenEnvelope(
        version=1,
        kid=kid,
        nonce=base64.b64encode(nonce).decode("ascii"),
        ciphertext=base64.b64encode(ciphertext_with_tag).decode("ascii"),
    )


def decrypt_invitation_token(
    envelope: EncryptedTokenEnvelope | dict[str, Any],
    key_bytes: bytes,
    expected_kid: str | None = None,
    invitation_id: UUID | str | None = None,
    event_id: UUID | str | None = None,
    purpose: str = "user_invitation",
) -> str:
    """Decrypt an AES-256-GCM token envelope and verify authenticity.

    Args:
        envelope: EncryptedTokenEnvelope or matching dict.
        key_bytes: Exactly 32 bytes of key material.
        expected_kid: Optional key identifier verification.
        invitation_id: Expected invitation UUID bound in AAD.
        event_id: Expected event UUID bound in AAD.
        purpose: Expected purpose string bound in AAD.

    Returns:
        Decrypted plaintext token string.

    Raises:
        UnsupportedEnvelopeVersionError: If envelope version != 1.
        InvalidKeyError: If key is invalid or kid mismatches.
        TokenDecryptionError: If ciphertext is tampered, tag fails, or AAD mismatches.
    """
    if len(key_bytes) != 32:
        raise InvalidKeyError(f"AES-256 requires a 32-byte key, got {len(key_bytes)} bytes.")

    if isinstance(envelope, dict):
        try:
            env = EncryptedTokenEnvelope.model_validate(envelope)
        except Exception as exc:
            raise CryptoError(f"Invalid encrypted envelope structure: {exc}") from exc
    else:
        env = envelope

    if env.version != 1:
        raise UnsupportedEnvelopeVersionError(
            f"Unsupported encrypted envelope version {env.version}. Expected version 1."
        )

    if expected_kid and env.kid != expected_kid:
        raise InvalidKeyError(
            f"Envelope key identifier '{env.kid}' does not match expected '{expected_kid}'."
        )

    try:
        nonce = base64.b64decode(env.nonce, validate=True)
        if len(nonce) != 12:
            raise TokenDecryptionError(
                f"Invalid nonce length: expected 12 bytes, got {len(nonce)} bytes."
            )
        ciphertext_with_tag = base64.b64decode(env.ciphertext, validate=True)
        if len(ciphertext_with_tag) < 16:
            raise TokenDecryptionError("Ciphertext too short to contain authentication tag.")
    except TokenDecryptionError:
        raise
    except Exception as exc:
        raise TokenDecryptionError(f"Failed to decode base64 envelope fields: {exc}") from exc

    aad = build_invitation_aad(invitation_id=invitation_id, event_id=event_id, purpose=purpose)
    aesgcm = AESGCM(key_bytes)

    try:
        plaintext_bytes = aesgcm.decrypt(nonce, ciphertext_with_tag, aad)
        return plaintext_bytes.decode("utf-8")
    except InvalidTag as exc:
        raise TokenDecryptionError(
            "Authentication tag verification failed: "
            "ciphertext tampered, wrong key, or AAD mismatch."
        ) from exc
    except Exception as exc:
        raise TokenDecryptionError(f"Unexpected decryption failure: {exc}") from exc

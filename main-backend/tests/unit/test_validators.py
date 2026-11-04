"""Unit tests for input validators in app.core.validators."""

from __future__ import annotations

import pytest

from app.core.exceptions import ValidationError
from app.core.validators import (
    EmailNormalizer,
    PasswordValidator,
    validate_country_code,
    validate_e164_phone,
    validate_iana_timezone,
    validate_industry,
    validate_iso_currency,
    validate_name,
    validate_organization_type,
    validate_team_size_range,
)


class TestPasswordValidator:
    def test_valid_passwords_without_composition_rules(self) -> None:
        """Verify password policy requires no mandatory character combinations."""
        # Lowercase only (no upper, no digit, no symbol)
        assert PasswordValidator.validate("alllowercasepass") == "alllowercasepass"

        # Uppercase only (no lower, no digit, no symbol)
        assert PasswordValidator.validate("ALLUPPERCASEPASS") == "ALLUPPERCASEPASS"

        # Digits only (not in blocklist)
        assert PasswordValidator.validate("987654321098") == "987654321098"

        # Punctuation allowed
        punct = "!@#$%^&*()-_+=~"
        assert PasswordValidator.validate(punct) == punct

        # Valid Unicode letters, digits, and punctuation (including non-English characters)
        fr_pass = "mot-de-passe-sécurisé-2026"
        assert PasswordValidator.validate(fr_pass) == fr_pass
        de_pass = "schlüssel-überprüfung-2026"
        assert PasswordValidator.validate(de_pass) == de_pass
        assert PasswordValidator.validate("unicode_pass_🔒_key_123") == "unicode_pass_🔒_key_123"
        assert PasswordValidator.validate("пароль_123456") == "пароль_123456"
        assert PasswordValidator.validate("パスワード_2026年") == "パスワード_2026年"
        assert PasswordValidator.validate("كلمة_السر_2026") == "كلمة_السر_2026"

    def test_reject_all_whitespace_characters(self) -> None:
        """Verify all whitespace characters (spaces, tabs, line breaks, etc.) are rejected."""
        # Standard spaces
        with pytest.raises(ValidationError, match="whitespace"):
            PasswordValidator.validate("pass word123")
        with pytest.raises(ValidationError, match="whitespace"):
            PasswordValidator.validate(" password123")
        with pytest.raises(ValidationError, match="whitespace"):
            PasswordValidator.validate("password123 ")

        # Tabs
        with pytest.raises(ValidationError, match="whitespace"):
            PasswordValidator.validate("pass\tword123")

        # Line breaks and carriage returns
        with pytest.raises(ValidationError, match="whitespace"):
            PasswordValidator.validate("password\n123")
        with pytest.raises(ValidationError, match="whitespace"):
            PasswordValidator.validate("pass\rword123")

        # Vertical tabs and form feeds
        with pytest.raises(ValidationError, match="whitespace"):
            PasswordValidator.validate("pass\vword123")
        with pytest.raises(ValidationError, match="whitespace"):
            PasswordValidator.validate("pass\fword123")

        # Non-breaking spaces and Unicode space separators
        with pytest.raises(ValidationError, match="whitespace"):
            PasswordValidator.validate("pass\u00a0word123")
        with pytest.raises(ValidationError, match="whitespace"):
            PasswordValidator.validate("pass\u2003word123")

    def test_password_length_limits(self) -> None:
        # Exactly 8 characters (boundary)
        assert PasswordValidator.validate("abcdefgh") == "abcdefgh"
        assert PasswordValidator.validate("1234567a") == "1234567a"

        # Less than 8 characters rejected
        with pytest.raises(ValidationError, match="at least 8 characters"):
            PasswordValidator.validate("short1!")

        with pytest.raises(ValidationError, match="at least 8 characters"):
            PasswordValidator.validate("")

        # Exactly 128 characters (boundary)
        long_pass = "A" * 128
        assert PasswordValidator.validate(long_pass) == long_pass

        # Exceeding 128 characters strictly rejected (no silent truncation)
        with pytest.raises(ValidationError, match="not exceed 128 characters"):
            PasswordValidator.validate("A" * 129)

    def test_no_silent_truncation(self) -> None:
        """Verify inputs exceeding 128 characters are rejected rather than silently truncated."""
        oversized = "x" * 150
        with pytest.raises(ValidationError, match="not exceed 128 characters"):
            PasswordValidator.validate(oversized)

    def test_confirmation_match(self) -> None:
        valid = "valid-passphrase"
        assert PasswordValidator.validate(valid, confirm=valid) == valid

        with pytest.raises(ValidationError, match="Passwords do not match"):
            PasswordValidator.validate(valid, confirm="different-passphrase")

    def test_common_passwords_blocklist(self) -> None:
        blocked = [
            "password",
            "Password",
            "12345678",
            "admin123",
            "qwerty123",
            "ADMIN123",
            "cmmspassword",
            "p@ssword",
        ]
        for p in blocked:
            with pytest.raises(ValidationError, match="too common"):
                PasswordValidator.validate(p)

    def test_reject_control_and_unprintable_characters(self) -> None:
        # Null bytes, bell, escape, and non-printable control codes
        with pytest.raises(ValidationError, match="control characters"):
            PasswordValidator.validate("pass\x00word123")
        with pytest.raises(ValidationError, match="control characters"):
            PasswordValidator.validate("pass\x07word123")
        with pytest.raises(ValidationError, match="control characters"):
            PasswordValidator.validate("pass\x1bword123")

    def test_preserves_input_without_modification(self) -> None:
        """Verify the validator returns the exact, unmodified input string."""
        sample = "P@ssw0rd_Schlüssel_🔒_2026!"
        validated = PasswordValidator.validate(sample)
        assert validated == sample
        assert validated is sample or validated == sample


class TestEmailNormalizer:
    def test_email_normalization(self) -> None:
        display, normalized = EmailNormalizer.normalize("  Maintenance.Admin@Example.COM  ")
        assert display == "Maintenance.Admin@Example.COM"
        # Local part preserves case, domain is lowercase
        assert normalized == "Maintenance.Admin@example.com"

    def test_empty_email_rejected(self) -> None:
        with pytest.raises(ValidationError, match="cannot be empty"):
            EmailNormalizer.normalize("")
        with pytest.raises(ValidationError, match="cannot be empty"):
            EmailNormalizer.normalize("   ")

    def test_invalid_email_format(self) -> None:
        invalid_emails = ["not-an-email", "@domain.com", "user@", "user@.com"]
        for email in invalid_emails:
            with pytest.raises(ValidationError, match="Invalid email address"):
                EmailNormalizer.normalize(email)

    def test_max_length_enforced(self) -> None:
        long_email = ("a" * 315) + "@example.com"
        with pytest.raises(ValidationError, match="not exceed 320 characters"):
            EmailNormalizer.normalize(long_email)


class TestFieldValidators:
    def test_validate_name(self) -> None:
        assert validate_name("  John Doe  ") == "John Doe"
        assert validate_name("François N'Diaye") == "François N'Diaye"
        assert validate_name("Acme Industrial Corp.") == "Acme Industrial Corp."

        with pytest.raises(ValidationError, match="cannot be empty"):
            validate_name("   ")

        with pytest.raises(ValidationError, match="control characters"):
            validate_name("Bad\x07Name")

        with pytest.raises(ValidationError, match="not exceed 10 characters"):
            validate_name("Long Name Exceeding", max_length=10)

    def test_validate_iana_timezone(self) -> None:
        assert validate_iana_timezone("UTC") == "UTC"
        assert validate_iana_timezone("Asia/Kolkata") == "Asia/Kolkata"
        assert validate_iana_timezone("America/New_York") == "America/New_York"

        with pytest.raises(ValidationError, match="Invalid IANA timezone"):
            validate_iana_timezone("Mars/Olympus_Mons")

    def test_validate_country_code(self) -> None:
        assert validate_country_code("in") == "IN"
        assert validate_country_code("US") == "US"
        assert validate_country_code("DE") == "DE"

        with pytest.raises(ValidationError, match="Invalid ISO 3166-1"):
            validate_country_code("XX")

    def test_validate_iso_currency(self) -> None:
        assert validate_iso_currency("usd") == "USD"
        assert validate_iso_currency("INR") == "INR"
        assert validate_iso_currency("EUR") == "EUR"

        with pytest.raises(ValidationError, match="Invalid ISO 4217"):
            validate_iso_currency("ZZZ")

    def test_validate_controlled_lists(self) -> None:
        assert validate_organization_type("Company") == "Company"
        with pytest.raises(ValidationError, match="Invalid organization type"):
            validate_organization_type("InvalidType")

        assert validate_industry("Manufacturing") == "Manufacturing"
        with pytest.raises(ValidationError, match="Invalid industry"):
            validate_industry("SpaceMining")

        assert validate_team_size_range("1-10") == "1-10"
        with pytest.raises(ValidationError, match="Invalid team size range"):
            validate_team_size_range("1000-5000")

    def test_validate_e164_phone(self) -> None:
        """Verify ITU-T E.164 phone number validation."""
        assert validate_e164_phone(None) is None
        assert validate_e164_phone("") is None
        assert validate_e164_phone("   ") is None
        assert validate_e164_phone("+919876543210") == "+919876543210"
        assert validate_e164_phone("  +919876543210  ") == "+919876543210"
        assert validate_e164_phone("+12025550143") == "+12025550143"
        assert validate_e164_phone("+447911123456") == "+447911123456"

        # Missing leading plus
        with pytest.raises(ValidationError, match="canonical E.164 format"):
            validate_e164_phone("9876543210")

        # Contains spaces or dashes
        with pytest.raises(ValidationError, match="canonical E.164 format"):
            validate_e164_phone("+91 98765 43210")

        # Too short
        with pytest.raises(ValidationError, match="canonical E.164 format"):
            validate_e164_phone("+123")

        # Invalid characters
        with pytest.raises(ValidationError, match="canonical E.164 format"):
            validate_e164_phone("+91987654321a")


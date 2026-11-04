"""Unified input validators for identity, organization, and security.

Provides reusable validators for password policy (NIST SP 800-63B), email normalization
(RFC 5321), full names, and controlled-list fields (timezones, currencies, countries).
"""

import re
import unicodedata
import zoneinfo
from typing import Final

import email_validator

from app.core.exceptions import ValidationError

# ITU-T E.164 canonical phone number pattern: + followed by 7 to 15 digits (first digit 1-9)
E164_PHONE_REGEX: Final[re.Pattern[str]] = re.compile(r"^\+[1-9]\d{6,14}$")

# Curated list of common/compromised passwords (case-insensitive local blocklist)
# NIST SP 800-63B §5.1.1 baseline blocklist
COMMON_PASSWORDS: Final[frozenset[str]] = frozenset(
    {
        "12345678",
        "123456789",
        "1234567890",
        "password",
        "password1",
        "password123",
        "qwerty123",
        "admin123",
        "welcome1",
        "letmein1",
        "changeme",
        "cmmspassword",
        "passw0rd",
        "p@ssword",
        "secret123",
        "master123",
        "operator1",
        "supervisor1",
        "manager1",
    }
)

# ISO 3166-1 alpha-2 officially assigned country codes
ISO_3166_1_ALPHA_2: Final[frozenset[str]] = frozenset(
    {
        "AD",
        "AE",
        "AF",
        "AG",
        "AI",
        "AL",
        "AM",
        "AO",
        "AQ",
        "AR",
        "AS",
        "AT",
        "AU",
        "AW",
        "AX",
        "AZ",
        "BA",
        "BB",
        "BD",
        "BE",
        "BF",
        "BG",
        "BH",
        "BI",
        "BJ",
        "BL",
        "BM",
        "BN",
        "BO",
        "BQ",
        "BR",
        "BS",
        "BT",
        "BV",
        "BW",
        "BY",
        "BZ",
        "CA",
        "CC",
        "CD",
        "CF",
        "CG",
        "CH",
        "CI",
        "CK",
        "CL",
        "CM",
        "CN",
        "CO",
        "CR",
        "CU",
        "CV",
        "CW",
        "CX",
        "CY",
        "CZ",
        "DE",
        "DJ",
        "DK",
        "DM",
        "DO",
        "DZ",
        "EC",
        "EE",
        "EG",
        "EH",
        "ER",
        "ES",
        "ET",
        "FI",
        "FJ",
        "FK",
        "FM",
        "FO",
        "FR",
        "GA",
        "GB",
        "GD",
        "GE",
        "GF",
        "GG",
        "GH",
        "GI",
        "GL",
        "GM",
        "GN",
        "GP",
        "GQ",
        "GR",
        "GS",
        "GT",
        "GU",
        "GW",
        "GY",
        "HK",
        "HM",
        "HN",
        "HR",
        "HT",
        "HU",
        "ID",
        "IE",
        "IL",
        "IM",
        "IN",
        "IO",
        "IQ",
        "IR",
        "IS",
        "IT",
        "JE",
        "JM",
        "JO",
        "JP",
        "KE",
        "KG",
        "KH",
        "KI",
        "KM",
        "KN",
        "KP",
        "KR",
        "KW",
        "KY",
        "KZ",
        "LA",
        "LB",
        "LC",
        "LI",
        "LK",
        "LR",
        "LS",
        "LT",
        "LU",
        "LV",
        "LY",
        "MA",
        "MC",
        "MD",
        "ME",
        "MF",
        "MG",
        "MH",
        "MK",
        "ML",
        "MM",
        "MN",
        "MO",
        "MP",
        "MQ",
        "MR",
        "MS",
        "MT",
        "MU",
        "MV",
        "MW",
        "MX",
        "MY",
        "MZ",
        "NA",
        "NC",
        "NE",
        "NF",
        "NG",
        "NI",
        "NL",
        "NO",
        "NP",
        "NR",
        "NU",
        "NZ",
        "OM",
        "PA",
        "PE",
        "PF",
        "PG",
        "PH",
        "PK",
        "PL",
        "PM",
        "PN",
        "PR",
        "PS",
        "PT",
        "PW",
        "PY",
        "QA",
        "RE",
        "RO",
        "RS",
        "RU",
        "RW",
        "SA",
        "SB",
        "SC",
        "SD",
        "SE",
        "SG",
        "SH",
        "SI",
        "SJ",
        "SK",
        "SL",
        "SM",
        "SN",
        "SO",
        "SR",
        "SS",
        "ST",
        "SV",
        "SX",
        "SY",
        "SZ",
        "TC",
        "TD",
        "TF",
        "TG",
        "TH",
        "TJ",
        "TK",
        "TL",
        "TM",
        "TN",
        "TO",
        "TR",
        "TT",
        "TV",
        "TW",
        "TZ",
        "UA",
        "UG",
        "UM",
        "US",
        "UY",
        "UZ",
        "VA",
        "VC",
        "VE",
        "VG",
        "VI",
        "VN",
        "VU",
        "WF",
        "WS",
        "YE",
        "YT",
        "ZA",
        "ZM",
        "ZW",
    }
)

# ISO 4217 alpha-3 currency codes
ISO_4217_ALPHA_3: Final[frozenset[str]] = frozenset(
    {
        "AED",
        "AFN",
        "ALL",
        "AMD",
        "ANG",
        "AOA",
        "ARS",
        "AUD",
        "AWG",
        "AZN",
        "BAM",
        "BBD",
        "BDT",
        "BGN",
        "BHD",
        "BIF",
        "BMD",
        "BND",
        "BOB",
        "BOV",
        "BRL",
        "BSD",
        "BTN",
        "BWP",
        "BYN",
        "BZD",
        "CAD",
        "CDF",
        "CHE",
        "CHF",
        "CHW",
        "CLF",
        "CLP",
        "CNY",
        "COP",
        "COU",
        "CRC",
        "CUC",
        "CUP",
        "CVE",
        "CZK",
        "DJF",
        "DKK",
        "DOP",
        "DZD",
        "EGP",
        "ERN",
        "ETB",
        "EUR",
        "FJD",
        "FKP",
        "GBP",
        "GEL",
        "GHS",
        "GIP",
        "GMD",
        "GNF",
        "GTQ",
        "GYD",
        "HKD",
        "HNL",
        "HRK",
        "HTG",
        "HUF",
        "IDR",
        "ILS",
        "INR",
        "IQD",
        "IRR",
        "ISK",
        "JMD",
        "JOD",
        "JPY",
        "KES",
        "KGS",
        "KHR",
        "KMF",
        "KPW",
        "KRW",
        "KWD",
        "KYD",
        "KZT",
        "LAK",
        "LBP",
        "LKR",
        "LRD",
        "LSL",
        "LYD",
        "MAD",
        "MDL",
        "MGA",
        "MKD",
        "MMK",
        "MNT",
        "MOP",
        "MRU",
        "MUR",
        "MVR",
        "MWK",
        "MXN",
        "MXV",
        "MYR",
        "MZN",
        "NAD",
        "NGN",
        "NIO",
        "NOK",
        "NPR",
        "NZD",
        "OMR",
        "PAB",
        "PEN",
        "PGK",
        "PHP",
        "PKR",
        "PLN",
        "PYG",
        "QAR",
        "RON",
        "RSD",
        "RUB",
        "RWF",
        "SAR",
        "SBD",
        "SCR",
        "SDG",
        "SEK",
        "SGD",
        "SHP",
        "SLE",
        "SLL",
        "SOS",
        "SRD",
        "SSP",
        "STN",
        "SVC",
        "SYP",
        "SZL",
        "THB",
        "TJS",
        "TMT",
        "TND",
        "TOP",
        "TRY",
        "TTD",
        "TWD",
        "TZS",
        "UAH",
        "UGX",
        "USD",
        "USN",
        "UYI",
        "UYU",
        "UYW",
        "UZS",
        "VED",
        "VES",
        "VND",
        "VUV",
        "WST",
        "XAF",
        "XCD",
        "XDR",
        "XOF",
        "XPF",
        "XSU",
        "XUA",
        "YER",
        "ZAR",
        "ZMW",
        "ZWL",
    }
)

APPROVED_INDUSTRIES: Final[frozenset[str]] = frozenset(
    {"Manufacturing", "Healthcare", "Energy", "Cement", "Automotive", "Other"}
)

APPROVED_ORG_TYPES: Final[frozenset[str]] = frozenset(
    {"Company", "Enterprise", "Plant", "Facility", "Other"}
)

APPROVED_TEAM_SIZE_RANGES: Final[frozenset[str]] = frozenset(
    {"1-10", "11-50", "51-200", "201-500", "500+"}
)


class PasswordValidator:
    """NIST SP 800-63B compliant password policy validator.

    Rules:
    - Minimum length: 8 characters (counted by Unicode code points, not bytes).
    - Maximum length: 128 characters (no silent truncation; rejected if exceeded).
    - Composition: No mandatory combination of uppercase, lowercase, digits,
      or special characters required.
    - Character set: Allows valid Unicode letters, digits, and punctuation,
      including non-English characters.
    - Whitespace rejection: Strictly rejects all whitespace characters,
      including spaces, tabs, line breaks, and other Unicode whitespace.
    - Rejects control characters (Unicode category 'Cc') and unprintable characters.
    - Rejects common/compromised passwords via curated local blocklist.
    - Verifies confirmation match if confirm parameter is provided.
    - Preserves input without modifying or normalizing the password.
    """

    MIN_LENGTH: int = 8
    MAX_LENGTH: int = 128

    @classmethod
    def validate(cls, password: str, confirm: str | None = None) -> str:
        """Validate password against length, whitespace, printable characters, and blocklist."""
        if not isinstance(password, str):
            raise ValidationError("Password must be a string.")

        # Length counted by Unicode characters (code points), not bytes
        char_len = len(password)
        if char_len < cls.MIN_LENGTH:
            raise ValidationError(f"Password must be at least {cls.MIN_LENGTH} characters long.")
        if char_len > cls.MAX_LENGTH:
            raise ValidationError(f"Password must not exceed {cls.MAX_LENGTH} characters long.")

        # Reject all whitespace characters (spaces, tabs, line breaks, non-breaking spaces, etc.)
        if any(c.isspace() for c in password):
            raise ValidationError(
                "Password must not contain whitespace characters, spaces, tabs, or line breaks."
            )

        # Allow valid Unicode letters, digits, and punctuation (including non-English characters).
        # Reject control characters (category 'Cc') and non-printable characters.
        if not all(c.isprintable() for c in password) or any(
            unicodedata.category(c) == "Cc" for c in password
        ):
            raise ValidationError(
                "Password must not contain control characters or unprintable characters."
            )

        # Check confirmation match if supplied
        if confirm is not None and password != confirm:
            raise ValidationError("Passwords do not match.")

        # Local blocklist check
        if password.lower() in COMMON_PASSWORDS:
            raise ValidationError(
                "Password is too common or easily guessed. Choose a stronger password."
            )

        return password


class EmailNormalizer:
    """RFC 5321 compliant email validator and normalizer."""

    MAX_LENGTH: int = 320

    @classmethod
    def normalize(cls, raw_email: str) -> tuple[str, str]:
        """Validate and normalize email.

        Returns (display_email, normalized_email).
        - display_email: whitespace stripped, original case preserved.
        - normalized_email: local-part case-sensitive, domain lowercase.
        """
        if not raw_email or not isinstance(raw_email, str):
            raise ValidationError("Email address cannot be empty.")

        stripped = raw_email.strip()
        if not stripped:
            raise ValidationError("Email address cannot be empty.")

        if len(stripped) > cls.MAX_LENGTH:
            raise ValidationError(f"Email address must not exceed {cls.MAX_LENGTH} characters.")

        try:
            valid = email_validator.validate_email(stripped, check_deliverability=False)
        except email_validator.EmailNotValidError as exc:
            raise ValidationError(f"Invalid email address: {exc}") from exc

        # Use normalized domain from validator, preserve local-part case
        local_part = valid.local_part
        domain_part = valid.domain.lower()

        normalized_email = f"{local_part}@{domain_part}"
        return stripped, normalized_email


def validate_name(name: str, max_length: int = 150) -> str:
    """Validate full name or organization name with Unicode support."""
    if not isinstance(name, str):
        raise ValidationError("Name must be a string.")

    normalized = unicodedata.normalize("NFC", name).strip()
    if not normalized:
        raise ValidationError("Name cannot be empty.")

    if len(normalized) > max_length:
        raise ValidationError(f"Name must not exceed {max_length} characters.")

    if any(unicodedata.category(c) == "Cc" for c in normalized):
        raise ValidationError("Name must not contain control characters.")

    return normalized


def validate_iana_timezone(tz: str) -> str:
    """Validate IANA timezone identifier against Python's zoneinfo available timezones."""
    if not isinstance(tz, str):
        raise ValidationError("Timezone must be a string.")

    cleaned = tz.strip()
    if cleaned not in zoneinfo.available_timezones():
        raise ValidationError(f"Invalid IANA timezone identifier: {cleaned}")
    return cleaned


def validate_country_code(code: str) -> str:
    """Validate ISO 3166-1 alpha-2 country code."""
    if not isinstance(code, str):
        raise ValidationError("Country code must be a string.")

    cleaned = code.strip().upper()
    if cleaned not in ISO_3166_1_ALPHA_2:
        raise ValidationError(f"Invalid ISO 3166-1 alpha-2 country code: {cleaned}")
    return cleaned


def validate_iso_currency(code: str) -> str:
    """Validate ISO 4217 alpha-3 currency code."""
    if not isinstance(code, str):
        raise ValidationError("Currency code must be a string.")

    cleaned = code.strip().upper()
    if cleaned not in ISO_4217_ALPHA_3:
        raise ValidationError(f"Invalid ISO 4217 alpha-3 currency code: {cleaned}")
    return cleaned


def validate_organization_type(org_type: str) -> str:
    """Validate organization type against approved list."""
    if not isinstance(org_type, str):
        raise ValidationError("Organization type must be a string.")

    cleaned = org_type.strip()
    if cleaned not in APPROVED_ORG_TYPES:
        raise ValidationError(
            f"Invalid organization type: '{cleaned}'. Must be one of: {sorted(APPROVED_ORG_TYPES)}"
        )
    return cleaned


def validate_industry(industry: str) -> str:
    """Validate industry against approved list."""
    if not isinstance(industry, str):
        raise ValidationError("Industry must be a string.")

    cleaned = industry.strip()
    if cleaned not in APPROVED_INDUSTRIES:
        raise ValidationError(
            f"Invalid industry: '{cleaned}'. Must be one of: {sorted(APPROVED_INDUSTRIES)}"
        )
    return cleaned


def validate_team_size_range(val: str) -> str:
    """Validate estimated team size range against approved list."""
    if not isinstance(val, str):
        raise ValidationError("Team size range must be a string.")

    cleaned = val.strip()
    if cleaned not in APPROVED_TEAM_SIZE_RANGES:
        allowed_list = sorted(APPROVED_TEAM_SIZE_RANGES)
        raise ValidationError(
            f"Invalid team size range: '{cleaned}'. Must be one of: {allowed_list}"
        )
    return cleaned


def validate_e164_phone(phone: str | None) -> str | None:
    """Validate phone number against ITU-T E.164 canonical standard.

    Returns the stripped E.164 string with leading '+', or None if empty/None.
    Raises ValidationError if the format does not conform to E.164.
    """
    if phone is None:
        return None

    cleaned = phone.strip()
    if not cleaned:
        return None

    if not E164_PHONE_REGEX.match(cleaned):
        raise ValidationError(
            f"Invalid phone number: '{cleaned}'. Phone number must be in canonical E.164 format "
            "with leading country calling code (e.g. +919876543210 or +12025550143)."
        )

    return cleaned


"""Unit tests for Asset Code generation."""

from __future__ import annotations

from unittest.mock import AsyncMock

import pytest

from app.modules.assets.code_generator import format_asset_code, generate_asset_code


class TestAssetCodeGenerator:
    """Test suite for asset code sequence formatting and generation."""

    def test_format_asset_code_standard(self) -> None:
        """Format 1-digit to 6-digit sequence values with leading zeros."""
        assert format_asset_code(1) == "ASSET-000001"
        assert format_asset_code(2) == "ASSET-000002"
        assert format_asset_code(42) == "ASSET-000042"
        assert format_asset_code(999) == "ASSET-000999"
        assert format_asset_code(999999) == "ASSET-999999"

    def test_format_asset_code_above_six_digits_no_truncation(self) -> None:
        """Sequence values >= 1,000,000 must not be truncated."""
        assert format_asset_code(1000000) == "ASSET-1000000"
        assert format_asset_code(1000001) == "ASSET-1000001"
        assert format_asset_code(1234567) == "ASSET-1234567"
        assert format_asset_code(99999999) == "ASSET-99999999"

    def test_format_asset_code_invalid_values(self) -> None:
        """Zero and negative sequence numbers must raise ValueError."""
        with pytest.raises(ValueError, match="positive integer"):
            format_asset_code(0)

        with pytest.raises(ValueError, match="positive integer"):
            format_asset_code(-1)

    @pytest.mark.anyio
    async def test_generate_asset_code_via_session(self) -> None:
        """generate_asset_code queries the sequence and formats the output."""
        mock_session = AsyncMock()
        mock_session.scalar.return_value = 105

        code = await generate_asset_code(mock_session)

        assert code == "ASSET-000105"
        mock_session.scalar.assert_awaited_once()

    @pytest.mark.anyio
    async def test_generate_asset_code_error_on_null_scalar(self) -> None:
        """generate_asset_code raises RuntimeError if sequence query returns None."""
        mock_session = AsyncMock()
        mock_session.scalar.return_value = None

        with pytest.raises(RuntimeError, match="Failed to fetch next value"):
            await generate_asset_code(mock_session)

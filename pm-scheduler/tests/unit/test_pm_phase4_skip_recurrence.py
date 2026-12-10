"""Deterministic unit tests for Option A (OD-4.5A) Skip recurrence grid preservation.

Verifies zero-I/O calendar arithmetic across:
- Daily, weekly, monthly, and annual frequencies.
- Month-end 29th, 30th, and 31st anchoring across February and 30-day months.
- Annual leap-year Feb 29 anchoring across non-leap years back to leap years.
- DST spring-forward nonexistent wall times and fall-back ambiguous local times (DG-3).
- Overdue skips spanning multiple intervals.
- Already-future valid boundaries preserved without blindly adding an extra interval.
- Strict rejection of rolling ``skipped_at + interval`` (Option B) behavior.
"""

from __future__ import annotations

from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

from app.modules.preventive_maintenance.domain.recurrence import (
    compute_next_due_after_skip,
    resolve_rule_grid_anchor_utc,
)
from app.modules.preventive_maintenance.enums import FirstDueMode, IntervalUnit


def test_option_a_daily_weekly_and_monthly_preserve_grid_not_skip_timestamp() -> None:
    """June 1 monthly rule skipped on June 15 MUST advance to July 1, NOT July 15."""
    # Monthly 1st (UTC)
    anchor = resolve_rule_grid_anchor_utc(
        effective_start_date=date(2026, 5, 1),
        first_due_mode=FirstDueMode.INTERVAL_AFTER_EFFECTIVE,
        first_due_at_utc=datetime(2026, 6, 1, 0, 0, tzinfo=timezone.utc),
        last_completed_at_utc=None,
        rule_due_at_utc=datetime(2026, 6, 1, 0, 0, tzinfo=timezone.utc),
        tz_name="UTC",
    )
    next_due = compute_next_due_after_skip(
        rule_due_at_utc=datetime(2026, 6, 1, 0, 0, tzinfo=timezone.utc),
        skipped_at_utc=datetime(2026, 6, 15, 14, 30, tzinfo=timezone.utc),
        interval_value=1,
        interval_unit=IntervalUnit.MONTH,
        tz_name="UTC",
        grid_anchor_utc=anchor,
    )
    assert next_due == datetime(2026, 7, 1, 0, 0, tzinfo=timezone.utc)
    assert next_due != datetime(2026, 7, 15, 14, 30, tzinfo=timezone.utc)

    # Daily skipped overdue by 3 days -> preserves midnight local Asia/Kolkata (+05:30)
    ist = ZoneInfo("Asia/Kolkata")
    daily_anchor = resolve_rule_grid_anchor_utc(
        effective_start_date=date(2026, 12, 9),
        first_due_mode=FirstDueMode.INTERVAL_AFTER_EFFECTIVE,
        first_due_at_utc=datetime(2026, 12, 10, 0, 0, tzinfo=ist).astimezone(timezone.utc),
        last_completed_at_utc=None,
        rule_due_at_utc=datetime(2026, 12, 10, 0, 0, tzinfo=ist).astimezone(timezone.utc),
        tz_name="Asia/Kolkata",
    )
    daily_next = compute_next_due_after_skip(
        rule_due_at_utc=datetime(2026, 12, 10, 0, 0, tzinfo=ist).astimezone(timezone.utc),
        skipped_at_utc=datetime(2026, 12, 13, 16, 45, tzinfo=ist).astimezone(timezone.utc),
        interval_value=1,
        interval_unit=IntervalUnit.DAY,
        tz_name="Asia/Kolkata",
        grid_anchor_utc=daily_anchor,
    )
    assert daily_next.astimezone(ist) == datetime(2026, 12, 14, 0, 0, tzinfo=ist)

    # Weekly anchored on Monday 08:00 UTC, skipped Thursday -> next Monday 08:00 UTC
    weekly_due = datetime(2026, 6, 1, 8, 0, tzinfo=timezone.utc)  # Monday
    weekly_next = compute_next_due_after_skip(
        rule_due_at_utc=weekly_due,
        skipped_at_utc=datetime(2026, 6, 4, 15, 0, tzinfo=timezone.utc),  # Thursday
        interval_value=1,
        interval_unit=IntervalUnit.WEEK,
        tz_name="UTC",
    )
    assert weekly_next == datetime(2026, 6, 8, 8, 0, tzinfo=timezone.utc)


def test_option_a_month_end_29_30_31_and_leap_year_feb_29_anchoring() -> None:
    """Month-end 29/30/31 and Feb 29 annual grids clamp in short months/years & restore anchor."""
    # 31st monthly anchor: Jan 31 -> Feb 28 (clamped); skipped Mar 5 -> Mar 31 (restored!)
    anchor_31 = resolve_rule_grid_anchor_utc(
        effective_start_date=date(2026, 1, 31),
        first_due_mode=FirstDueMode.INTERVAL_AFTER_EFFECTIVE,
        first_due_at_utc=datetime(2026, 2, 28, 0, 0, tzinfo=timezone.utc),
        last_completed_at_utc=None,
        rule_due_at_utc=datetime(2026, 2, 28, 0, 0, tzinfo=timezone.utc),
        tz_name="UTC",
    )
    next_31 = compute_next_due_after_skip(
        rule_due_at_utc=datetime(2026, 2, 28, 0, 0, tzinfo=timezone.utc),
        skipped_at_utc=datetime(2026, 3, 5, 10, 0, tzinfo=timezone.utc),
        interval_value=1,
        interval_unit=IntervalUnit.MONTH,
        tz_name="UTC",
        grid_anchor_utc=anchor_31,
    )
    assert next_31 == datetime(2026, 3, 31, 0, 0, tzinfo=timezone.utc)

    # Skipped April 5 on the same 31st anchor -> April 30 (clamped)
    next_31_apr = compute_next_due_after_skip(
        rule_due_at_utc=datetime(2026, 2, 28, 0, 0, tzinfo=timezone.utc),
        skipped_at_utc=datetime(2026, 4, 5, 10, 0, tzinfo=timezone.utc),
        interval_value=1,
        interval_unit=IntervalUnit.MONTH,
        tz_name="UTC",
        grid_anchor_utc=anchor_31,
    )
    assert next_31_apr == datetime(2026, 4, 30, 0, 0, tzinfo=timezone.utc)

    # 30th monthly anchor: Jan 30 -> Feb 28 -> skipped Mar 2 -> Mar 30
    anchor_30 = datetime(2026, 1, 30, 0, 0, tzinfo=timezone.utc)
    next_30 = compute_next_due_after_skip(
        rule_due_at_utc=datetime(2026, 2, 28, 0, 0, tzinfo=timezone.utc),
        skipped_at_utc=datetime(2026, 3, 2, 9, 0, tzinfo=timezone.utc),
        interval_value=1,
        interval_unit=IntervalUnit.MONTH,
        tz_name="UTC",
        grid_anchor_utc=anchor_30,
    )
    assert next_30 == datetime(2026, 3, 30, 0, 0, tzinfo=timezone.utc)

    # 29th monthly anchor in leap year 2028: Jan 29 -> Feb 29 (2028 leap!)
    anchor_29 = datetime(2028, 1, 29, 0, 0, tzinfo=timezone.utc)
    next_29 = compute_next_due_after_skip(
        rule_due_at_utc=datetime(2028, 1, 29, 0, 0, tzinfo=timezone.utc),
        skipped_at_utc=datetime(2028, 2, 5, 9, 0, tzinfo=timezone.utc),
        interval_value=1,
        interval_unit=IntervalUnit.MONTH,
        tz_name="UTC",
        grid_anchor_utc=anchor_29,
    )
    assert next_29 == datetime(2028, 2, 29, 0, 0, tzinfo=timezone.utc)

    # Annual Feb 29 across non-leap years (2025/2026/2027 -> Feb 28) restores Feb 29 in 2028!
    anchor_feb29 = datetime(2024, 2, 29, 0, 0, tzinfo=timezone.utc)
    next_2025 = compute_next_due_after_skip(
        rule_due_at_utc=datetime(2024, 2, 29, 0, 0, tzinfo=timezone.utc),
        skipped_at_utc=datetime(2024, 6, 1, 0, 0, tzinfo=timezone.utc),
        interval_value=1,
        interval_unit=IntervalUnit.YEAR,
        tz_name="UTC",
        grid_anchor_utc=anchor_feb29,
    )
    assert next_2025 == datetime(2025, 2, 28, 0, 0, tzinfo=timezone.utc)

    next_2028 = compute_next_due_after_skip(
        rule_due_at_utc=datetime(2027, 2, 28, 0, 0, tzinfo=timezone.utc),
        skipped_at_utc=datetime(2027, 3, 15, 0, 0, tzinfo=timezone.utc),
        interval_value=1,
        interval_unit=IntervalUnit.YEAR,
        tz_name="UTC",
        grid_anchor_utc=anchor_feb29,
    )
    assert next_2028 == datetime(2028, 2, 29, 0, 0, tzinfo=timezone.utc)


def test_option_a_dst_spring_forward_fall_back_and_future_boundary_preservation() -> None:
    """Verify DG-3 DST gap/fold rules and preservation of already-future boundaries."""
    ny = ZoneInfo("America/New_York")

    # Spring-forward gap: 2026-03-08 02:30 does not exist -> shifts to 03:30 EDT (07:30 UTC)
    anchor_spring = datetime(2026, 3, 7, 2, 30, tzinfo=ny).astimezone(timezone.utc)
    next_gap = compute_next_due_after_skip(
        rule_due_at_utc=anchor_spring,
        skipped_at_utc=datetime(2026, 3, 7, 14, 0, tzinfo=ny).astimezone(timezone.utc),
        interval_value=1,
        interval_unit=IntervalUnit.DAY,
        tz_name="America/New_York",
        grid_anchor_utc=anchor_spring,
    )
    assert next_gap == datetime(2026, 3, 8, 7, 30, tzinfo=timezone.utc)
    assert next_gap.astimezone(ny).hour == 3
    assert next_gap.astimezone(ny).minute == 30

    # Skipped after the gap day -> March 9 restores original 02:30 local wall time
    next_post_gap = compute_next_due_after_skip(
        rule_due_at_utc=anchor_spring,
        skipped_at_utc=datetime(2026, 3, 8, 12, 0, tzinfo=ny).astimezone(timezone.utc),
        interval_value=1,
        interval_unit=IntervalUnit.DAY,
        tz_name="America/New_York",
        grid_anchor_utc=anchor_spring,
    )
    assert next_post_gap.astimezone(ny).hour == 2
    assert next_post_gap.astimezone(ny).minute == 30
    assert next_post_gap.astimezone(ny).day == 9

    # Fall-back ambiguous local time: 2026-11-01 01:30 selects fold=0 (EDT, -04:00 -> 05:30 UTC)
    anchor_fall = datetime(2026, 10, 31, 1, 30, tzinfo=ny).astimezone(timezone.utc)
    next_fall = compute_next_due_after_skip(
        rule_due_at_utc=anchor_fall,
        skipped_at_utc=datetime(2026, 10, 31, 12, 0, tzinfo=ny).astimezone(timezone.utc),
        interval_value=1,
        interval_unit=IntervalUnit.DAY,
        tz_name="America/New_York",
        grid_anchor_utc=anchor_fall,
    )
    assert next_fall == datetime(2026, 11, 1, 5, 30, tzinfo=timezone.utc)

    # Already-future scheduled boundary MUST be preserved without advancing an extra interval
    future_due = datetime(2026, 12, 25, 0, 0, tzinfo=timezone.utc)
    skipped_early = datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc)
    preserved = compute_next_due_after_skip(
        rule_due_at_utc=future_due,
        skipped_at_utc=skipped_early,
        interval_value=1,
        interval_unit=IntervalUnit.MONTH,
        tz_name="UTC",
    )
    assert preserved == future_due

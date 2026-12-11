"""Deterministic unit tests for the Phase 3 pure Time Based recurrence calculator.

Covers:
- DAY, WEEK, MONTH, YEAR intervals (min=1, max=9999, validation errors)
- Month-end clamping (Jan 31 leap/non-leap, Mar 31, May 31)
- Leap-year annual clamping (DG-2: Feb 29 + 1y -> Feb 28; + 4y -> Feb 29)
- DST spring-forward nonexistent wall time & fall-back fold=0 (DG-3)
- Local wall-clock preservation across DST vs fixed elapsed seconds
- Asia/Kolkata, UTC, America/New_York, Europe/Berlin & midnight date boundaries
- First-due modes (DG-1: INTERVAL_AFTER_EFFECTIVE vs IMMEDIATE)
- Rolling completion-based recurrence & delayed qualifying completion
- Timezone snapshot invariance
- O(1) bounded missed-cycle counting across boundaries and multi-decade downtime
"""

from __future__ import annotations

from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

import pytest

from app.modules.preventive_maintenance.domain.recurrence import (
    add_time_based_interval,
    compute_first_due_at,
    compute_missed_cycle_details,
    compute_missed_cycles,
    compute_next_due_from_completion,
    validate_iana_timezone,
)
from app.modules.preventive_maintenance.enums import FirstDueMode, FrequencyType, IntervalUnit
from app.modules.preventive_maintenance.exceptions import (
    InvalidTimezoneError,
    RecurrenceCalculationError,
)


def test_day_week_month_year_positive_and_max_intervals() -> None:
    base = datetime(2026, 1, 10, 8, 30, tzinfo=timezone.utc)
    assert add_time_based_interval(base, 1, IntervalUnit.DAY, "UTC") == datetime(
        2026, 1, 11, 8, 30, tzinfo=timezone.utc
    )
    assert add_time_based_interval(base, 2, IntervalUnit.WEEK, "UTC") == datetime(
        2026, 1, 24, 8, 30, tzinfo=timezone.utc
    )
    assert add_time_based_interval(base, 3, IntervalUnit.MONTH, "UTC") == datetime(
        2026, 4, 10, 8, 30, tzinfo=timezone.utc
    )
    assert add_time_based_interval(base, 1, IntervalUnit.YEAR, "UTC") == datetime(
        2027, 1, 10, 8, 30, tzinfo=timezone.utc
    )
    # Maximum supported interval (9999 days)
    max_days = add_time_based_interval(base, 9999, IntervalUnit.DAY, "UTC")
    assert (max_days - base).days == 9999


def test_validation_rejects_invalid_inputs() -> None:
    aware = datetime(2026, 1, 1, 0, 0, tzinfo=timezone.utc)
    naive = datetime(2026, 1, 1, 0, 0)

    # Naive datetime rejected
    with pytest.raises(RecurrenceCalculationError):
        add_time_based_interval(naive, 1, IntervalUnit.DAY, "UTC")
    with pytest.raises(RecurrenceCalculationError):
        compute_next_due_from_completion(naive, 1, IntervalUnit.DAY, "UTC")
    with pytest.raises(RecurrenceCalculationError):
        compute_first_due_at(
            date(2026, 1, 1), naive, FirstDueMode.IMMEDIATE, 1, IntervalUnit.DAY, "UTC"
        )

    # Unsupported frequency types rejected
    for bad_freq in ("USAGE_BASED", "CONDITION_BASED", "METER"):
        with pytest.raises(RecurrenceCalculationError):
            add_time_based_interval(
                aware, 1, IntervalUnit.DAY, "UTC", frequency_type=bad_freq
            )

    # Invalid interval bounds and types rejected
    for bad_val in (0, -5, 10000):
        with pytest.raises(RecurrenceCalculationError):
            add_time_based_interval(aware, bad_val, IntervalUnit.DAY, "UTC")
    with pytest.raises(RecurrenceCalculationError):
        add_time_based_interval(aware, True, IntervalUnit.DAY, "UTC")  # type: ignore[arg-type]

    # Unsupported units rejected
    for bad_unit in ("HOUR", "MINUTE", "QUARTER"):
        with pytest.raises(RecurrenceCalculationError):
            add_time_based_interval(aware, 1, bad_unit, "UTC")

    # Invalid IANA timezones rejected
    for bad_tz in ("", "   ", "Mars/Olympus", "EST555"):
        with pytest.raises(InvalidTimezoneError):
            validate_iana_timezone(bad_tz)
        with pytest.raises(InvalidTimezoneError):
            add_time_based_interval(aware, 1, IntervalUnit.DAY, bad_tz)

    # Invalid first-due mode rejected
    with pytest.raises(RecurrenceCalculationError):
        compute_first_due_at(
            date(2026, 1, 1), aware, "NEXT_MONDAY", 1, IntervalUnit.DAY, "UTC"
        )


def test_month_end_and_leap_year_clamping_dg2() -> None:
    # Jan 31 + 1 MONTH -> Feb 28 (2025 non-leap) & Feb 29 (2024 leap)
    jan31_2025 = datetime(2025, 1, 31, 9, 0, tzinfo=timezone.utc)
    assert add_time_based_interval(jan31_2025, 1, IntervalUnit.MONTH, "UTC") == datetime(
        2025, 2, 28, 9, 0, tzinfo=timezone.utc
    )

    jan31_2024 = datetime(2024, 1, 31, 9, 0, tzinfo=timezone.utc)
    assert add_time_based_interval(jan31_2024, 1, IntervalUnit.MONTH, "UTC") == datetime(
        2024, 2, 29, 9, 0, tzinfo=timezone.utc
    )

    # Mar 31 + 1 MONTH -> Apr 30; May 31 + 1 MONTH -> Jun 30
    mar31 = datetime(2026, 3, 31, 6, 0, tzinfo=timezone.utc)
    assert add_time_based_interval(mar31, 1, IntervalUnit.MONTH, "UTC") == datetime(
        2026, 4, 30, 6, 0, tzinfo=timezone.utc
    )
    may31 = datetime(2026, 5, 31, 6, 0, tzinfo=timezone.utc)
    assert add_time_based_interval(may31, 1, IntervalUnit.MONTH, "UTC") == datetime(
        2026, 6, 30, 6, 0, tzinfo=timezone.utc
    )

    # DG-2 Leap-day annual clamping: 2024-02-29 + 1 YEAR -> 2025-02-28; + 4 YEARS -> 2028-02-29
    leap_day = datetime(2024, 2, 29, 10, 0, tzinfo=timezone.utc)
    assert add_time_based_interval(leap_day, 1, IntervalUnit.YEAR, "UTC") == datetime(
        2025, 2, 28, 10, 0, tzinfo=timezone.utc
    )
    assert add_time_based_interval(leap_day, 4, IntervalUnit.YEAR, "UTC") == datetime(
        2028, 2, 29, 10, 0, tzinfo=timezone.utc
    )


def test_dst_spring_forward_fall_back_and_local_wall_clock_dg3() -> None:
    ny = ZoneInfo("America/New_York")

    # Local wall-clock preservation across US spring-forward (2026-03-08 clocks jump 02:00->03:00):
    # 2026-03-07 09:00 EST (14:00Z) + 1 DAY -> 2026-03-08 09:00 EDT (13:00Z) = 23 elapsed hours!
    before_spring = datetime(2026, 3, 7, 9, 0, tzinfo=ny).astimezone(timezone.utc)
    after_spring = add_time_based_interval(before_spring, 1, IntervalUnit.DAY, "America/New_York")
    assert after_spring.astimezone(ny).hour == 9
    assert after_spring.astimezone(ny).minute == 0
    assert (after_spring - before_spring).total_seconds() == 23 * 3600

    # Nonexistent spring-forward local time (2026-03-08 02:30 does not exist in NY):
    # 2026-03-07 02:30 EST + 1 DAY -> shifts forward by 1h gap -> 2026-03-08 03:30 EDT (07:30Z)
    pre_gap = datetime(2026, 3, 7, 2, 30, tzinfo=ny).astimezone(timezone.utc)
    resolved_gap = add_time_based_interval(pre_gap, 1, IntervalUnit.DAY, "America/New_York")
    resolved_local = resolved_gap.astimezone(ny)
    assert (resolved_local.year, resolved_local.month, resolved_local.day) == (2026, 3, 8)
    assert (resolved_local.hour, resolved_local.minute) == (3, 30)
    assert resolved_gap == datetime(2026, 3, 8, 7, 30, tzinfo=timezone.utc)

    # Ambiguous fall-back local time (2026-11-01 01:30 occurs twice in NY):
    # 2026-10-31 01:30 EDT + 1 DAY -> fold=0 (first occurrence, 01:30 EDT = 05:30Z)
    pre_fallback = datetime(2026, 10, 31, 1, 30, tzinfo=ny).astimezone(timezone.utc)
    resolved_ambig = add_time_based_interval(pre_fallback, 1, IntervalUnit.DAY, "America/New_York")
    assert resolved_ambig == datetime(2026, 11, 1, 5, 30, tzinfo=timezone.utc)
    assert resolved_ambig.astimezone(ny).fold == 0

    # Local wall-clock preservation across 25h fall-back day:
    # 2026-10-31 09:00 EDT (13:00Z) + 1 DAY -> 2026-11-01 09:00 EST (14:00Z) = 25 elapsed hours!
    before_fall = datetime(2026, 10, 31, 9, 0, tzinfo=ny).astimezone(timezone.utc)
    after_fall = add_time_based_interval(before_fall, 1, IntervalUnit.DAY, "America/New_York")
    assert after_fall.astimezone(ny).hour == 9
    assert (after_fall - before_fall).total_seconds() == 25 * 3600


def test_asia_kolkata_midnight_and_first_due_modes_dg1() -> None:
    activated = datetime(2026, 12, 15, 10, 15, 30, tzinfo=timezone.utc)

    # First due anchors effective_start_date at 00:00:00 in Asia/Kolkata (+05:30)
    # 2026-12-15 00:00 IST = 2026-12-14 18:30:00Z (independent of interval)
    due_ist = compute_first_due_at(
        effective_start_date=date(2026, 12, 15),
        activated_at_utc=activated,
        first_due_mode=FirstDueMode.INTERVAL_AFTER_EFFECTIVE,
        interval_value=7,
        interval_unit=IntervalUnit.DAY,
        tz_name="Asia/Kolkata",
    )
    assert due_ist == datetime(2026, 12, 14, 18, 30, 0, tzinfo=timezone.utc)

    # Same effective_start_date anchor applies regardless of legacy first_due_mode value
    due_imm = compute_first_due_at(
        effective_start_date=date(2026, 12, 15),
        activated_at_utc=activated,
        first_due_mode=FirstDueMode.IMMEDIATE,
        interval_value=1,
        interval_unit=IntervalUnit.DAY,
        tz_name="Asia/Kolkata",
    )
    assert due_imm == datetime(2026, 12, 14, 18, 30, 0, tzinfo=timezone.utc)

    # Midnight date-boundary anchor across America/New_York (-05:00 in winter)
    due_ny = compute_first_due_at(
        effective_start_date=date(2026, 12, 15),
        activated_at_utc=activated,
        first_due_mode=FirstDueMode.INTERVAL_AFTER_EFFECTIVE,
        interval_value=1,
        interval_unit=IntervalUnit.MONTH,
        tz_name="America/New_York",
    )
    # 2026-12-15 00:00 EST = 2026-12-15 05:00:00Z
    assert due_ny == datetime(2026, 12, 15, 5, 0, 0, tzinfo=timezone.utc)


def test_rolling_completion_delayed_completion_and_timezone_invariance() -> None:
    # Due Jan 1, completed late on Jan 5 14:20 IST -> next due is Jan 12 14:20 IST (not Jan 8)
    ist = ZoneInfo("Asia/Kolkata")
    late_completion = datetime(2026, 1, 5, 14, 20, tzinfo=ist).astimezone(timezone.utc)
    next_due = compute_next_due_from_completion(
        qualifying_completion_at_utc=late_completion,
        interval_value=7,
        interval_unit=IntervalUnit.DAY,
        tz_name="Asia/Kolkata",
    )
    assert next_due == datetime(2026, 1, 12, 14, 20, tzinfo=ist).astimezone(timezone.utc)

    # Timezone snapshot invariance: same UTC instant produces distinct local-calendar results
    # when two assets persist different IANA timezone snapshots.
    utc_instant = datetime(2026, 1, 31, 20, 0, tzinfo=timezone.utc)
    # In UTC: Jan 31 + 1 MONTH -> Feb 28 20:00Z
    next_utc = compute_next_due_from_completion(utc_instant, 1, IntervalUnit.MONTH, "UTC")
    # In Asia/Kolkata (+05:30): Feb 1 01:30 IST + 1 MONTH -> Mar 1 01:30 IST = Feb 28 20:00Z?
    # Feb 1 01:30 IST is 2026-01-31 20:00Z -> +1 MONTH in IST = 2026-03-01 01:30 IST = Feb 28 20:00Z
    # Check 2026-01-31 22:00Z = 2026-02-01 03:30 IST vs 2026-01-31 17:00 EST:
    utc_late_jan = datetime(2026, 1, 31, 22, 0, tzinfo=timezone.utc)
    next_ist = compute_next_due_from_completion(utc_late_jan, 1, IntervalUnit.MONTH, "Asia/Kolkata")
    next_ny = compute_next_due_from_completion(
        utc_late_jan, 1, IntervalUnit.MONTH, "America/New_York"
    )
    assert next_ist.astimezone(ist).month == 3 and next_ist.astimezone(ist).day == 1
    assert next_ny.astimezone(ZoneInfo("America/New_York")).month == 2
    assert next_ny.astimezone(ZoneInfo("America/New_York")).day == 28
    assert next_utc == datetime(2026, 2, 28, 20, 0, tzinfo=timezone.utc)


def test_missed_cycles_exact_boundaries_and_extended_downtime() -> None:
    due = datetime(2026, 1, 1, 0, 0, tzinfo=timezone.utc)

    # Before or exactly at due_at -> 0 skipped (original due cycle is NOT counted as skipped)
    assert (
        compute_missed_cycles(
            due, datetime(2025, 12, 31, 23, 59, tzinfo=timezone.utc), 1, IntervalUnit.DAY, "UTC"
        )
        == 0
    )
    assert compute_missed_cycles(due, due, 1, IntervalUnit.DAY, "UTC") == 0
    # 23h59m overdue -> still within cycle 1 -> 0 additional cycles skipped
    assert (
        compute_missed_cycles(
            due, datetime(2026, 1, 1, 23, 59, tzinfo=timezone.utc), 1, IntervalUnit.DAY, "UTC"
        )
        == 0
    )
    # Exactly at boundary Day 2 -> 1 skipped cycle
    assert (
        compute_missed_cycles(
            due, datetime(2026, 1, 2, 0, 0, tzinfo=timezone.utc), 1, IntervalUnit.DAY, "UTC"
        )
        == 1
    )
    # Day 5 12:00 -> boundaries Jan 2, 3, 4, 5 -> 4 skipped cycles
    assert (
        compute_missed_cycles(
            due, datetime(2026, 1, 5, 12, 0, tzinfo=timezone.utc), 1, IntervalUnit.DAY, "UTC"
        )
        == 4
    )

    # Monthly clamping missed cycles: Jan 31 due, ref Apr 30 -> Feb 28 (1), Mar 31 (2), Apr 30 (3)
    jan31 = datetime(2026, 1, 31, 0, 0, tzinfo=timezone.utc)
    assert (
        compute_missed_cycles(
            jan31, datetime(2026, 2, 28, 0, 0, tzinfo=timezone.utc), 1, IntervalUnit.MONTH, "UTC"
        )
        == 1
    )
    assert (
        compute_missed_cycles(
            jan31, datetime(2026, 4, 30, 0, 0, tzinfo=timezone.utc), 1, IntervalUnit.MONTH, "UTC"
        )
        == 3
    )

    # Weekly & Yearly
    assert (
        compute_missed_cycles(
            due, datetime(2026, 1, 22, 0, 0, tzinfo=timezone.utc), 1, IntervalUnit.WEEK, "UTC"
        )
        == 3
    )
    assert (
        compute_missed_cycles(
            due, datetime(2029, 1, 1, 0, 0, tzinfo=timezone.utc), 1, IntervalUnit.YEAR, "UTC"
        )
        == 3
    )

    # Extended 20-year daily downtime computes instantaneously in O(1) (no unbounded loop)
    twenty_years_later = datetime(2046, 1, 1, 0, 0, tzinfo=timezone.utc)
    expected_days = (twenty_years_later.date() - due.date()).days
    assert (
        compute_missed_cycles(
            due,
            twenty_years_later,
            1,
            IntervalUnit.DAY,
            "UTC",
            frequency_type=FrequencyType.TIME_BASED,
        )
        == expected_days
    )


def test_missed_cycle_details_first_and_last_bounds_across_dst_and_leap_years() -> None:
    # Zero missed cycles -> (0, None, None)
    due = datetime(2026, 1, 1, 0, 0, tzinfo=timezone.utc)
    assert compute_missed_cycle_details(
        due, datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc), 1, IntervalUnit.DAY, "UTC"
    ) == (0, None, None)

    # Exactly 1 missed cycle (DAY)
    assert compute_missed_cycle_details(
        due, datetime(2026, 1, 2, 0, 0, tzinfo=timezone.utc), 1, IntervalUnit.DAY, "UTC"
    ) == (
        1,
        datetime(2026, 1, 2, 0, 0, tzinfo=timezone.utc),
        datetime(2026, 1, 2, 0, 0, tzinfo=timezone.utc),
    )

    # Month-end boundaries: Jan 31 + 1 MONTH -> Feb 28 (first), Mar 31, Apr 30 (last)
    jan31 = datetime(2026, 1, 31, 0, 0, tzinfo=timezone.utc)
    cnt_m, first_m, last_m = compute_missed_cycle_details(
        jan31, datetime(2026, 5, 1, 0, 0, tzinfo=timezone.utc), 1, IntervalUnit.MONTH, "UTC"
    )
    assert (cnt_m, first_m, last_m) == (
        3,
        datetime(2026, 2, 28, 0, 0, tzinfo=timezone.utc),
        datetime(2026, 4, 30, 0, 0, tzinfo=timezone.utc),
    )

    # Leap-day YEAR boundaries (DG-2): 2024-02-29 + 1y -> 2025-02-28 (first) .. 2028-02-29 (last)
    leap_due = datetime(2024, 2, 29, 0, 0, tzinfo=timezone.utc)
    cnt_y, first_y, last_y = compute_missed_cycle_details(
        leap_due, datetime(2028, 3, 1, 0, 0, tzinfo=timezone.utc), 1, IntervalUnit.YEAR, "UTC"
    )
    assert (cnt_y, first_y, last_y) == (
        4,
        datetime(2025, 2, 28, 0, 0, tzinfo=timezone.utc),
        datetime(2028, 2, 29, 0, 0, tzinfo=timezone.utc),
    )

    # DST spring-forward boundary in America/New_York (2026-03-08 02:30 jumps to 03:30 EDT = 07:30Z)
    ny = ZoneInfo("America/New_York")
    dst_due = datetime(2026, 3, 7, 2, 30, tzinfo=ny).astimezone(timezone.utc)
    cnt_dst, first_dst, last_dst = compute_missed_cycle_details(
        dst_due,
        datetime(2026, 3, 9, 12, 0, tzinfo=timezone.utc),
        1,
        IntervalUnit.DAY,
        "America/New_York",
    )
    assert cnt_dst == 2
    assert first_dst == datetime(2026, 3, 8, 7, 30, tzinfo=timezone.utc)
    assert last_dst == datetime(2026, 3, 9, 6, 30, tzinfo=timezone.utc)  # 02:30 EDT day after

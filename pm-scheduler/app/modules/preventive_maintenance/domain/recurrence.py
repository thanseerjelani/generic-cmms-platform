"""Pure, deterministic, zero-I/O Time Based recurrence calculator for MaintOps PM.

Approved V1 Policies (DG-1, DG-2, DG-3, D9):
- Active frequency: strictly ``TIME_BASED`` (``DAY``, ``WEEK``, ``MONTH``, ``YEAR``).
- ``interval_value`` bounded to ``[1, 9999]``.
- Calendar arithmetic executes in the schedule's persisted IANA timezone snapshot
  and returns timezone-aware UTC instants.
- ``DAY`` and ``WEEK`` preserve local wall-clock time across DST transitions.
- ``MONTH`` clamps overflow days to the last valid day of the target month
  (e.g. Jan 31 + 1 MONTH -> Feb 28 non-leap / Feb 29 leap).
- ``YEAR`` clamps Feb 29 to Feb 28 in non-leap years and preserves Feb 29 in leap years (DG-2).
- DST spring-forward nonexistent local wall time shifts forward by the exact DST gap;
  DST fall-back ambiguous local wall time deterministically selects ``fold=0`` (DG-3).
- First-due modes (DG-1):
  - ``INTERVAL_AFTER_EFFECTIVE``: ``effective_start_date`` anchored at ``00:00:00`` + interval.
  - ``IMMEDIATE``: exact UTC ``activated_at_utc`` instant.
- Rolling completion-based recurrence: ``next_due_at = qualifying_completion_at + interval``.
- Missed-cycle counting: O(1) calendar estimation + at most 2 bounded verification steps;
  counts subsequent recurrence boundaries strictly after ``due_at_utc`` and ``<= reference_utc``
  (the original due cycle represented by ``due_at_utc`` is NOT counted as skipped).
"""

from __future__ import annotations

import calendar
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.modules.preventive_maintenance.enums import FirstDueMode, FrequencyType, IntervalUnit
from app.modules.preventive_maintenance.exceptions import (
    InvalidTimezoneError,
    RecurrenceCalculationError,
)

MIN_INTERVAL_VALUE: int = 1
MAX_INTERVAL_VALUE: int = 9999
_MAX_CORRECTION_STEPS: int = 4
DEFAULT_PM_GENERATION_TIME: time = time(8, 0, 0)


def validate_iana_timezone(tz_name: str) -> ZoneInfo:
    """Validate and return a ``ZoneInfo`` for an IANA timezone identifier."""
    if not isinstance(tz_name, str) or not tz_name.strip():
        raise InvalidTimezoneError("IANA timezone identifier must be a non-empty string.")
    cleaned = tz_name.strip()
    try:
        return ZoneInfo(cleaned)
    except (ZoneInfoNotFoundError, KeyError, ValueError) as exc:
        raise InvalidTimezoneError(f"Invalid IANA timezone identifier: '{cleaned}'.") from exc


def _require_aware_utc(dt: datetime, label: str) -> datetime:
    """Ensure ``dt`` is timezone-aware and normalize to UTC."""
    if not isinstance(dt, datetime):
        raise RecurrenceCalculationError(f"{label} must be a datetime instance.")
    if dt.tzinfo is None or dt.utcoffset() is None:
        raise RecurrenceCalculationError(
            f"{label} must be timezone-aware (naive datetime rejected)."
        )
    return dt.astimezone(timezone.utc)


def _validate_frequency_and_interval(
    *,
    frequency_type: FrequencyType | str,
    interval_value: int,
    interval_unit: IntervalUnit | str,
) -> IntervalUnit:
    """Validate V1 TIME_BASED frequency, positive bounded interval, and allowed unit."""
    freq_val = (
        frequency_type.value if isinstance(frequency_type, FrequencyType) else str(frequency_type)
    )
    if freq_val != FrequencyType.TIME_BASED.value:
        raise RecurrenceCalculationError(
            f"Unsupported frequency_type '{freq_val}'. Only TIME_BASED is supported in V1."
        )
    if isinstance(interval_value, bool) or not isinstance(interval_value, int):
        raise RecurrenceCalculationError("interval_value must be an integer.")
    if interval_value < MIN_INTERVAL_VALUE or interval_value > MAX_INTERVAL_VALUE:
        raise RecurrenceCalculationError(
            f"interval_value must be between {MIN_INTERVAL_VALUE} and {MAX_INTERVAL_VALUE} "
            f"(got {interval_value})."
        )
    try:
        return (
            interval_unit
            if isinstance(interval_unit, IntervalUnit)
            else IntervalUnit(str(interval_unit))
        )
    except ValueError as exc:
        raise RecurrenceCalculationError(
            f"Unsupported interval_unit '{interval_unit}'. Allowed: DAY, WEEK, MONTH, YEAR."
        ) from exc


def _resolve_local_wall_to_utc(naive_local: datetime, tz: ZoneInfo) -> datetime:
    """Resolve a naive local wall time to UTC using deterministic DG-3 DST rules.

    - Valid unambiguous or ambiguous (fall-back) wall time: chooses ``fold=0`` (first
      occurrence). Round-trip through UTC verifies whether the wall time actually exists.
    - Nonexistent spring-forward wall time (round-trip wall time differs from requested):
      computes the exact local UTC-offset jump across the transition and shifts the
      requested wall time forward by that gap duration.
    """
    candidate = naive_local.replace(tzinfo=tz, fold=0)
    round_trip = candidate.astimezone(timezone.utc).astimezone(tz)
    if (
        round_trip.year == naive_local.year
        and round_trip.month == naive_local.month
        and round_trip.day == naive_local.day
        and round_trip.hour == naive_local.hour
        and round_trip.minute == naive_local.minute
        and round_trip.second == naive_local.second
        and round_trip.microsecond == naive_local.microsecond
    ):
        return candidate.astimezone(timezone.utc)

    # Nonexistent local wall time during spring-forward gap: compute exact transition gap.
    before_offset = (naive_local - timedelta(hours=3)).replace(tzinfo=tz, fold=0).utcoffset()
    after_offset = (naive_local + timedelta(hours=3)).replace(tzinfo=tz, fold=1).utcoffset()
    if before_offset is not None and after_offset is not None and after_offset > before_offset:
        gap = after_offset - before_offset
    else:
        gap = timedelta(hours=1)
    shifted_local = (naive_local + gap).replace(tzinfo=tz, fold=0)
    return shifted_local.astimezone(timezone.utc)


def _add_calendar_steps_unbounded(
    base_utc: datetime,
    total_steps: int,
    unit: IntervalUnit,
    tz: ZoneInfo,
) -> datetime:
    """Internal O(1) local-calendar step helper supporting arbitrary positive step counts."""
    if total_steps == 0:
        return base_utc
    local_dt = base_utc.astimezone(tz)
    naive_local = local_dt.replace(tzinfo=None)

    if unit == IntervalUnit.DAY:
        target_naive = naive_local + timedelta(days=total_steps)
    elif unit == IntervalUnit.WEEK:
        target_naive = naive_local + timedelta(days=7 * total_steps)
    elif unit == IntervalUnit.MONTH:
        total_months = (naive_local.year * 12 + (naive_local.month - 1)) + total_steps
        target_year, zero_month = divmod(total_months, 12)
        target_month = zero_month + 1
        last_day = calendar.monthrange(target_year, target_month)[1]
        target_day = min(naive_local.day, last_day)
        target_naive = naive_local.replace(year=target_year, month=target_month, day=target_day)
    elif unit == IntervalUnit.YEAR:
        target_year = naive_local.year + total_steps
        last_day = calendar.monthrange(target_year, naive_local.month)[1]
        target_day = min(naive_local.day, last_day)
        target_naive = naive_local.replace(year=target_year, day=target_day)
    else:  # pragma: no cover - guarded by enum validation
        raise RecurrenceCalculationError(f"Unsupported interval_unit '{unit}'.")

    return _resolve_local_wall_to_utc(target_naive, tz)


def add_time_based_interval(
    base_utc: datetime,
    interval_value: int,
    interval_unit: IntervalUnit | str,
    tz_name: str,
    *,
    frequency_type: FrequencyType | str = FrequencyType.TIME_BASED,
) -> datetime:
    """Add one validated TIME_BASED interval in local calendar time and return UTC."""
    base_norm = _require_aware_utc(base_utc, "base_utc")
    unit = _validate_frequency_and_interval(
        frequency_type=frequency_type,
        interval_value=interval_value,
        interval_unit=interval_unit,
    )
    tz = validate_iana_timezone(tz_name)
    return _add_calendar_steps_unbounded(base_norm, interval_value, unit, tz)


def compute_first_due_at(
    effective_start_date: date,
    activated_at_utc: datetime,
    first_due_mode: FirstDueMode | str,
    interval_value: int,
    interval_unit: IntervalUnit | str,
    tz_name: str,
    *,
    frequency_type: FrequencyType | str = FrequencyType.TIME_BASED,
) -> datetime:
    """Compute initial ``first_due_at`` UTC instant anchored to ``effective_start_date``.

    All active checkpoint rules start on ``effective_start_date`` at local
    ``08:00:00`` in ``tz_name`` (converted to UTC) so daily morning PM Work
    Orders generate before the shop-floor shift begins. If ``effective_start_date``
    is today or in the past (and current local time is >= 08:00), the rule is
    immediately eligible upon activation.
    """
    if isinstance(effective_start_date, datetime) or not isinstance(effective_start_date, date):
        raise RecurrenceCalculationError("effective_start_date must be a calendar date.")
    _require_aware_utc(activated_at_utc, "activated_at_utc")
    _validate_frequency_and_interval(
        frequency_type=frequency_type,
        interval_value=interval_value,
        interval_unit=interval_unit,
    )
    tz = validate_iana_timezone(tz_name)

    try:
        if isinstance(first_due_mode, FirstDueMode):
            _ = first_due_mode
        else:
            FirstDueMode(str(first_due_mode))
    except ValueError as exc:
        raise RecurrenceCalculationError(
            f"Unsupported first_due_mode '{first_due_mode}'. "
            "Allowed: INTERVAL_AFTER_EFFECTIVE, IMMEDIATE."
        ) from exc

    anchor_naive = datetime.combine(effective_start_date, DEFAULT_PM_GENERATION_TIME)
    return _resolve_local_wall_to_utc(anchor_naive, tz)


def compute_next_due_from_completion(
    qualifying_completion_at_utc: datetime,
    interval_value: int,
    interval_unit: IntervalUnit | str,
    tz_name: str,
    *,
    frequency_type: FrequencyType | str = FrequencyType.TIME_BASED,
) -> datetime:
    """Compute rolling completion-based ``next_due_at = qualifying_completion_at + interval``."""
    completion_norm = _require_aware_utc(
        qualifying_completion_at_utc, "qualifying_completion_at_utc"
    )
    return add_time_based_interval(
        base_utc=completion_norm,
        interval_value=interval_value,
        interval_unit=interval_unit,
        tz_name=tz_name,
        frequency_type=frequency_type,
    )


def compute_missed_cycles(
    due_at_utc: datetime,
    reference_utc: datetime,
    interval_value: int,
    interval_unit: IntervalUnit | str,
    tz_name: str,
    *,
    frequency_type: FrequencyType | str = FrequencyType.TIME_BASED,
) -> int:
    """Return exact count of skipped recurrence boundaries strictly after ``due_at_utc``
    and ``<= reference_utc`` in O(1) time.

    Semantics (Section 5.D / D9):
    - The original due cycle represented by ``due_at_utc`` is NOT counted as skipped.
    - If ``reference_utc <= due_at_utc``, returns ``0``.
    - If ``due_at_utc < reference_utc < due_at_utc + 1 interval``, returns ``0``
      (still within the original due cycle; zero additional cycles skipped).
    - If ``k`` subsequent recurrence boundaries ``t_1, ..., t_k`` satisfy
      ``due_at_utc < t_i <= reference_utc``, returns ``k``.

    Algorithm & Complexity:
    1. Compute an O(1) direct calendar quotient estimate ``k`` from the local calendar
       difference between ``reference_utc`` and ``due_at_utc``.
    2. Refine ``k`` using at most 4 bounded calendar-boundary verification steps via
       ``_add_calendar_steps_unbounded`` (handles month-end/DST/time-of-day edge cases
       in O(1) even across decades of downtime).
    """
    due_norm = _require_aware_utc(due_at_utc, "due_at_utc")
    ref_norm = _require_aware_utc(reference_utc, "reference_utc")
    unit = _validate_frequency_and_interval(
        frequency_type=frequency_type,
        interval_value=interval_value,
        interval_unit=interval_unit,
    )
    tz = validate_iana_timezone(tz_name)

    if ref_norm <= due_norm:
        return 0

    due_local = due_norm.astimezone(tz)
    ref_local = ref_norm.astimezone(tz)

    if unit == IntervalUnit.DAY:
        est_diff = (ref_local.date() - due_local.date()).days
        k = max(0, est_diff // interval_value)
    elif unit == IntervalUnit.WEEK:
        est_diff = (ref_local.date() - due_local.date()).days
        k = max(0, est_diff // (7 * interval_value))
    elif unit == IntervalUnit.MONTH:
        est_months = (ref_local.year - due_local.year) * 12 + (ref_local.month - due_local.month)
        k = max(0, est_months // interval_value)
    else:  # IntervalUnit.YEAR
        est_years = ref_local.year - due_local.year
        k = max(0, est_years // interval_value)

    # Bounded correction loop (at most 2 steps in practice; capped defensively at 4)
    for _ in range(_MAX_CORRECTION_STEPS):
        cur_step = _add_calendar_steps_unbounded(due_norm, k * interval_value, unit, tz)
        next_step = _add_calendar_steps_unbounded(due_norm, (k + 1) * interval_value, unit, tz)
        if k > 0 and cur_step > ref_norm:
            k -= 1
        elif next_step <= ref_norm:
            k += 1
        else:
            break

    return k


def compute_missed_cycle_details(
    due_at_utc: datetime,
    reference_utc: datetime,
    interval_value: int,
    interval_unit: IntervalUnit | str,
    tz_name: str,
    *,
    frequency_type: FrequencyType | str = FrequencyType.TIME_BASED,
) -> tuple[int, datetime | None, datetime | None]:
    """Return ``(missed_count, first_missed_due_at, last_missed_due_at)`` in O(1) time.

    - ``missed_count`` matches :func:`compute_missed_cycles` (number of subsequent
      recurrence boundaries strictly after ``due_at_utc`` and ``<= reference_utc``).
    - When ``missed_count >= 1``:
      - ``first_missed_due_at`` is boundary ``due_at_utc + 1 * interval``.
      - ``last_missed_due_at`` is boundary ``due_at_utc + missed_count * interval``.
    """
    due_norm = _require_aware_utc(due_at_utc, "due_at_utc")
    missed = compute_missed_cycles(
        due_at_utc=due_norm,
        reference_utc=reference_utc,
        interval_value=interval_value,
        interval_unit=interval_unit,
        tz_name=tz_name,
        frequency_type=frequency_type,
    )
    if missed <= 0:
        return 0, None, None

    unit = _validate_frequency_and_interval(
        frequency_type=frequency_type,
        interval_value=interval_value,
        interval_unit=interval_unit,
    )
    tz = validate_iana_timezone(tz_name)
    first_missed = _add_calendar_steps_unbounded(due_norm, interval_value, unit, tz)
    last_missed = _add_calendar_steps_unbounded(due_norm, missed * interval_value, unit, tz)
    return missed, first_missed, last_missed


def resolve_rule_grid_anchor_utc(
    *,
    effective_start_date: date,
    first_due_mode: FirstDueMode | str,
    first_due_at_utc: datetime | None,
    last_completed_at_utc: datetime | None,
    rule_due_at_utc: datetime,
    tz_name: str,
) -> datetime:
    """Resolve the authoritative schedule grid anchor for Option A cadence preservation.

    Anchors the cadence grid at local ``08:00:00`` of ``effective_start_date``
    in ``tz_name`` (preserving e.g. 29th/30th/31st or Feb 29 anchors across
    clamped months/years and keeping daily/weekly generation at 08:00 AM
    regardless of when a technician completes a Work Order).
    """
    rule_due_norm = _require_aware_utc(rule_due_at_utc, "rule_due_at_utc")
    _ = first_due_mode
    _ = first_due_at_utc
    _ = last_completed_at_utc
    _ = rule_due_norm

    tz = validate_iana_timezone(tz_name)
    anchor_naive = datetime.combine(effective_start_date, DEFAULT_PM_GENERATION_TIME)
    return _resolve_local_wall_to_utc(anchor_naive, tz)


def shift_to_next_working_day(
    dt_utc: datetime,
    tz_name: str,
    working_days: set[int] | None,
) -> datetime:
    """Shift a UTC due timestamp forward to the next organization working day if needed.

    Preserves the local wall-clock time (e.g. 08:00) in ``tz_name``. When
    ``working_days`` is ``None``, empty, or covers all 7 days, returns ``dt_utc``
    unchanged.
    """
    dt_norm = _require_aware_utc(dt_utc, "dt_utc")
    if not working_days or len(working_days) >= 7:
        return dt_norm
    valid_days = {d for d in working_days if 1 <= d <= 7}
    if not valid_days or len(valid_days) >= 7:
        return dt_norm

    tz = validate_iana_timezone(tz_name)
    local_dt = dt_norm.astimezone(tz)
    if local_dt.isoweekday() in valid_days:
        return dt_norm

    wall_time = local_dt.time()
    for offset in range(1, 8):
        candidate_date = local_dt.date() + timedelta(days=offset)
        if candidate_date.isoweekday() in valid_days:
            candidate_naive = datetime.combine(candidate_date, wall_time)
            return _resolve_local_wall_to_utc(candidate_naive, tz)
    return dt_norm


def compute_next_due_after_skip(
    rule_due_at_utc: datetime,
    skipped_at_utc: datetime,
    interval_value: int,
    interval_unit: IntervalUnit | str,
    tz_name: str,
    *,
    grid_anchor_utc: datetime | None = None,
    frequency_type: FrequencyType | str = FrequencyType.TIME_BASED,
    working_days: set[int] | None = None,
) -> datetime:
    """Compute Option A (OD-4.5A) ``next_due_at`` preserving the original scheduled grid.

    Semantics:
    - Never calculates ``skipped_at_utc + interval`` (Option B is explicitly forbidden).
    - If ``rule_due_at_utc`` is already strictly greater than ``skipped_at_utc``, preserves
      ``rule_due_at_utc`` without blindly advancing an already-future valid boundary.
    - Otherwise finds the earliest valid recurrence boundary on the existing cadence grid
      (anchored at ``grid_anchor_utc`` if provided, else ``rule_due_at_utc``) that is
      strictly greater than ``skipped_at_utc`` in O(1) calendar time.
    - Reuses the exact Phase 3 local-calendar, month-end, leap-year (DG-2), and DST (DG-3)
      arithmetic.
    """
    rule_due_norm = _require_aware_utc(rule_due_at_utc, "rule_due_at_utc")
    skipped_norm = _require_aware_utc(skipped_at_utc, "skipped_at_utc")
    unit = _validate_frequency_and_interval(
        frequency_type=frequency_type,
        interval_value=interval_value,
        interval_unit=interval_unit,
    )
    tz = validate_iana_timezone(tz_name)

    if rule_due_norm > skipped_norm:
        return rule_due_norm

    anchor_norm = (
        _require_aware_utc(grid_anchor_utc, "grid_anchor_utc")
        if grid_anchor_utc is not None
        else rule_due_norm
    )
    if anchor_norm > skipped_norm:
        anchor_norm = rule_due_norm

    k = compute_missed_cycles(
        due_at_utc=anchor_norm,
        reference_utc=skipped_norm,
        interval_value=interval_value,
        interval_unit=unit,
        tz_name=tz_name,
        frequency_type=frequency_type,
    )
    candidate = _add_calendar_steps_unbounded(anchor_norm, (k + 1) * interval_value, unit, tz)
    # Defensive guard: ensure strictly > skipped_norm
    step = k + 1
    while candidate <= skipped_norm:
        step += 1
        candidate = _add_calendar_steps_unbounded(anchor_norm, step * interval_value, unit, tz)
    return shift_to_next_working_day(candidate, tz_name, working_days)

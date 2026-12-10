"""Durable Time Based Due Evaluator Worker for MaintOps PM Scheduler.

Invocation:
    python -m app.workers.due_evaluator

Architecture:
- Independent async polling process (no reliance on UI/API activity or in-memory state).
- PostgreSQL ``pm.*`` tables are the single source of truth.
- Multi-worker concurrency safety via ``SELECT ... FOR UPDATE SKIP LOCKED`` on
  ``pm.pm_schedules`` plus partial unique open-occurrence constraints.
- Zero external HTTP or RabbitMQ I/O inside database transactions (Phase 3 DG-6).
- Graceful ``SIGINT``/``SIGTERM`` shutdown and structured logging via ``structlog``.
"""

from __future__ import annotations

import asyncio
import signal
import socket
import sys
from datetime import datetime
from typing import TYPE_CHECKING
from uuid import uuid4

import structlog
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import PmSettings, get_pm_settings
from app.core.logging import configure_logging
from app.database import all_models  # noqa: F401
from app.modules.preventive_maintenance.services.evaluation_service import (
    ClockFn,
    EvaluationCycleSummary,
    PmEvaluationService,
)

if TYPE_CHECKING:
    from types import FrameType

logger = structlog.get_logger("app.workers.due_evaluator")


class PmDueEvaluatorWorker:
    """Durable background worker evaluating due Time Based PM schedules."""

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        settings: PmSettings,
        *,
        worker_id: str | None = None,
        clock: ClockFn | None = None,
    ) -> None:
        self.session_factory = session_factory
        self.settings = settings
        self.worker_id = worker_id or f"pm-eval-{socket.gethostname()}-{uuid4().hex[:8]}"
        self.batch_size = settings.evaluator_batch_size
        self.poll_interval = settings.evaluator_poll_interval_seconds
        self.clock = clock

    async def process_cycle(
        self,
        *,
        evaluation_at: datetime | None = None,
    ) -> EvaluationCycleSummary:
        """Execute one bounded due-evaluation cycle in a fresh database session."""
        correlation_id = f"{self.worker_id}:{uuid4().hex[:12]}"
        async with self.session_factory() as session:
            service = PmEvaluationService(session, clock=self.clock)
            summary = await service.evaluate_due_batch(
                evaluation_at=evaluation_at,
                batch_size=self.batch_size,
                correlation_id=correlation_id,
            )

        if summary.claimed_schedules > 0 or summary.failed_schedules > 0:
            logger.info(
                "PM evaluator cycle completed",
                worker_id=self.worker_id,
                evaluation_at=summary.evaluation_at.isoformat(),
                claimed_schedules=summary.claimed_schedules,
                occurrences_created=summary.occurrences_created,
                skipped_cycle_records=summary.skipped_cycle_records_created,
                failed_schedules=summary.failed_schedules,
            )
        return summary

    async def run(self, shutdown_event: asyncio.Event | None = None) -> None:
        """Run continuous polling loop until shutdown is signaled."""
        stop_event = shutdown_event or asyncio.Event()
        if not self.settings.evaluator_enabled:
            logger.warning(
                "PM due evaluator worker disabled by configuration (EVALUATOR_ENABLED=false)",
                worker_id=self.worker_id,
            )
            return

        logger.info(
            "Starting PM due evaluator worker",
            worker_id=self.worker_id,
            database=self.settings.safe_db_repr(),
            batch_size=self.batch_size,
            poll_interval_seconds=self.poll_interval,
        )

        while not stop_event.is_set():
            try:
                summary = await self.process_cycle()
                # If a full clean batch was claimed, immediately drain remaining due work;
                # wait the normal poll interval if any schedule failed to avoid a hot spin loop.
                if (
                    summary.claimed_schedules >= self.batch_size
                    and summary.failed_schedules == 0
                    and not stop_event.is_set()
                ):
                    continue
            except asyncio.CancelledError:
                logger.info("PM due evaluator loop cancelled", worker_id=self.worker_id)
                break
            except Exception:
                logger.exception(
                    "PM due evaluator cycle failed unexpectedly; retrying after poll interval",
                    worker_id=self.worker_id,
                )

            try:
                await asyncio.wait_for(stop_event.wait(), timeout=self.poll_interval)
            except asyncio.TimeoutError:
                continue

        logger.info("PM due evaluator worker stopped cleanly", worker_id=self.worker_id)


async def _run_main() -> None:
    settings = get_pm_settings()
    configure_logging(settings.log_level)

    engine: AsyncEngine = create_async_engine(
        settings.async_database_url,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_timeout=settings.db_pool_timeout,
        pool_pre_ping=True,
        echo=settings.db_echo,
    )
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )
    shutdown_event = asyncio.Event()

    def _handle_signal(signum: int, _frame: FrameType | None) -> None:
        logger.info("Received shutdown signal", signal=signum)
        shutdown_event.set()

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            signal.signal(sig, _handle_signal)
        except (ValueError, OSError):
            pass

    worker = PmDueEvaluatorWorker(session_factory=session_factory, settings=settings)
    try:
        await worker.run(shutdown_event=shutdown_event)
    finally:
        await engine.dispose()


def main() -> None:
    """CLI entry point for ``python -m app.workers.due_evaluator``."""
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    asyncio.run(_run_main())


if __name__ == "__main__":
    main()

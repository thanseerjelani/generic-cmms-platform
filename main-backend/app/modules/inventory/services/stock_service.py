"""Service layer for concurrency-safe, idempotent Global Stock Operations (Stage I-3).

Implements:
- Receive Stock (RECEIPT: +quantity)
- Issue Stock (ISSUE: -quantity, rejects negative balance)
- Return Stock (RETURN: +quantity, requires reason or reference)
- Adjust Stock (ADJUSTMENT: INCREASE / DECREASE with mandatory reason, rejects negative balance)

All operations lock ``inventory.stock_balances`` via ``SELECT ... FOR UPDATE``,
validate UOM decimal precision, update on-hand balance + version and append an
immutable ``inventory.inventory_transactions`` entry atomically in one transaction.
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from uuid import UUID

import structlog
from sqlalchemy.exc import IntegrityError

from app.core.exceptions import ValidationError
from app.events.outbox import enqueue_outbox_event
from app.modules.inventory.code_generator import generate_transaction_number
from app.modules.inventory.enums import (
    AdjustmentDirection,
    StockStatus,
    TransactionReasonCode,
    TransactionType,
)
from app.modules.inventory.events import build_stock_status_changed_envelope
from app.modules.inventory.exceptions import (
    IdempotencyConflictError,
    InsufficientStockError,
    MaterialInactiveError,
    MaterialNotFoundError,
)
from app.modules.inventory.models.inventory_transaction import InventoryTransaction
from app.modules.inventory.models.stock_policy import StockPolicy
from app.modules.inventory.repositories.stock_repository import StockRepository
from app.modules.inventory.schemas.material import StockBalanceOut, UomSummary
from app.modules.inventory.schemas.stock_operations import (
    StockAdjustmentRequest,
    StockIssueRequest,
    StockOperationResponse,
    StockReceiptRequest,
    StockReturnRequest,
)
from app.modules.inventory.schemas.transaction import InventoryTransactionOut
from app.modules.inventory.services.stock_status_service import StockStatusService
from app.modules.inventory.validators import validate_quantity_precision

logger = structlog.get_logger(__name__)


class StockService:
    """Orchestrates atomic global stock movements on a single balance per Material."""

    def __init__(self, repo: StockRepository) -> None:
        self.repo = repo

    @staticmethod
    def _to_transaction_out(tx: InventoryTransaction) -> InventoryTransactionOut:
        return InventoryTransactionOut(
            id=tx.id,
            transaction_number=tx.transaction_number,
            organization_id=tx.organization_id,
            material_id=tx.material_id,
            transaction_type=TransactionType(tx.transaction_type),
            adjustment_direction=(
                AdjustmentDirection(tx.adjustment_direction)
                if tx.adjustment_direction is not None
                else None
            ),
            quantity=tx.quantity,
            quantity_delta=tx.quantity_delta,
            balance_after=tx.balance_after,
            unit_of_measure=UomSummary.model_validate(tx.unit_of_measure),
            reason_code=tx.reason_code,
            reason_text=tx.reason_text,
            reference_text=tx.reference_text,
            idempotency_key=tx.idempotency_key,
            created_by_user_id=tx.created_by_user_id,
            created_at=tx.created_at,
        )

    @staticmethod
    def _resolve_idempotency_key(
        body_key: str | None,
        header_key: str | None,
    ) -> str | None:
        cleaned_header: str | None = None
        if header_key is not None:
            stripped = header_key.strip()
            if stripped:
                if len(stripped) > 128:
                    raise ValidationError("Idempotency-Key header must not exceed 128 characters.")
                cleaned_header = stripped

        if body_key is not None and cleaned_header is not None and body_key != cleaned_header:
            raise ValidationError(
                "Conflicting idempotency_key values supplied in request body and "
                "Idempotency-Key header."
            )
        return body_key or cleaned_header

    async def _build_replay_or_conflict(
        self,
        existing_tx: InventoryTransaction,
        *,
        material_id: UUID,
        transaction_type: TransactionType,
        adjustment_direction: AdjustmentDirection | None,
        quantity: Decimal,
        stock_policy: StockPolicy | None,
        decimal_precision: int,
    ) -> StockOperationResponse:
        expected_dir = adjustment_direction.value if adjustment_direction is not None else None
        if (
            existing_tx.material_id != material_id
            or existing_tx.transaction_type != transaction_type.value
            or existing_tx.adjustment_direction != expected_dir
            or existing_tx.quantity != quantity
        ):
            raise IdempotencyConflictError()

        balance = await self.repo.get_stock_balance(
            existing_tx.organization_id, existing_tx.material_id
        )
        if balance is None:
            raise RuntimeError(
                f"Data integrity error: Material '{existing_tx.material_id}' "
                "is missing global stock balance."
            )

        current_status = StockStatusService.evaluate_from_policy(
            on_hand_quantity=balance.on_hand_quantity,
            stock_policy=stock_policy,
            decimal_precision=decimal_precision,
        )
        return StockOperationResponse(
            transaction=self._to_transaction_out(existing_tx),
            stock_balance=StockBalanceOut.model_validate(balance),
            stock_status=current_status,
            idempotent_replay=True,
        )

    async def _execute_movement(
        self,
        *,
        organization_id: UUID,
        actor_user_id: UUID,
        material_id: UUID,
        transaction_type: TransactionType,
        reason_code: TransactionReasonCode,
        raw_quantity: Decimal,
        adjustment_direction: AdjustmentDirection | None,
        reason_text: str | None,
        reference_text: str | None,
        idempotency_key: str | None,
    ) -> StockOperationResponse:
        # 1. Verify material exists within caller's organization and is active
        material = await self.repo.get_material_in_org(organization_id, material_id)
        if material is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")
        if not material.is_active:
            raise MaterialInactiveError(
                f"Material '{material.material_code}' is inactive and cannot accept stock changes."
            )

        # 2. Validate quantity precision against the material's UOM
        uom = material.unit_of_measure
        quantity = validate_quantity_precision(
            raw_quantity,
            decimal_precision=uom.decimal_precision,
            field_label="Quantity",
            uom_code=uom.code,
        )

        # 3. Fast-path idempotency check before taking row lock
        if idempotency_key is not None:
            existing_tx = await self.repo.get_transaction_by_idempotency_key(
                organization_id, idempotency_key
            )
            if existing_tx is not None:
                return await self._build_replay_or_conflict(
                    existing_tx,
                    material_id=material.id,
                    transaction_type=transaction_type,
                    adjustment_direction=adjustment_direction,
                    quantity=quantity,
                    stock_policy=material.stock_policy,
                    decimal_precision=uom.decimal_precision,
                )

        # 4. Determine signed delta
        if transaction_type in (TransactionType.RECEIPT, TransactionType.RETURN):
            quantity_delta = quantity
        elif transaction_type == TransactionType.ISSUE:
            quantity_delta = -quantity
        elif transaction_type == TransactionType.ADJUSTMENT:
            if adjustment_direction == AdjustmentDirection.INCREASE:
                quantity_delta = quantity
            elif adjustment_direction == AdjustmentDirection.DECREASE:
                quantity_delta = -quantity
            else:
                raise ValidationError("Adjustment requires an explicit INCREASE or DECREASE.")
        else:
            raise ValidationError(f"Unsupported transaction type '{transaction_type}'.")

        # 5. Atomic locked balance update + immutable ledger insert
        try:
            balance = await self.repo.lock_stock_balance(organization_id, material.id)
            if balance is None:
                raise RuntimeError(
                    f"Data integrity error: Material '{material.id}' "
                    "is missing global stock balance."
                )

            # Re-check idempotency inside the row lock to guard against concurrent retries
            if idempotency_key is not None:
                existing_locked = await self.repo.get_transaction_by_idempotency_key(
                    organization_id, idempotency_key
                )
                if existing_locked is not None:
                    return await self._build_replay_or_conflict(
                        existing_locked,
                        material_id=material.id,
                        transaction_type=transaction_type,
                        adjustment_direction=adjustment_direction,
                        quantity=quantity,
                        stock_policy=material.stock_policy,
                        decimal_precision=uom.decimal_precision,
                    )

            previous_status: StockStatus = StockStatusService.evaluate_from_policy(
                on_hand_quantity=balance.on_hand_quantity,
                stock_policy=material.stock_policy,
                decimal_precision=uom.decimal_precision,
            )

            new_balance = balance.on_hand_quantity + quantity_delta
            if new_balance < Decimal("0"):
                raise InsufficientStockError(
                    f"Insufficient on-hand stock for '{material.material_code}': "
                    f"available {balance.on_hand_quantity} {uom.code}, "
                    f"requested reduction {quantity} {uom.code}."
                )

            new_status: StockStatus = StockStatusService.evaluate_from_policy(
                on_hand_quantity=new_balance,
                stock_policy=material.stock_policy,
                decimal_precision=uom.decimal_precision,
            )

            now = datetime.now(timezone.utc)
            balance.on_hand_quantity = new_balance
            balance.version += 1
            balance.updated_at = now

            tx_number = await generate_transaction_number(self.repo.session)
            tx = InventoryTransaction(
                transaction_number=tx_number,
                organization_id=organization_id,
                material_id=material.id,
                transaction_type=transaction_type.value,
                adjustment_direction=(
                    adjustment_direction.value if adjustment_direction is not None else None
                ),
                quantity=quantity,
                quantity_delta=quantity_delta,
                balance_after=new_balance,
                unit_of_measure_id=uom.id,
                reason_code=reason_code.value,
                reason_text=reason_text,
                reference_text=reference_text,
                idempotency_key=idempotency_key,
                created_by_user_id=actor_user_id,
                created_at=now,
            )
            await self.repo.create_transaction(tx)

            # Minimal threshold-crossing outbox event: emit ONLY when derived status changes
            if previous_status != new_status:
                policy = material.stock_policy
                envelope = build_stock_status_changed_envelope(
                    organization_id=organization_id,
                    material_id=material.id,
                    material_code=material.material_code,
                    material_name=material.material_name,
                    previous_status=previous_status,
                    new_status=new_status,
                    on_hand_quantity=new_balance,
                    unit_of_measure_code=uom.code,
                    minimum_quantity=policy.minimum_quantity if policy is not None else None,
                    maximum_quantity=policy.maximum_quantity if policy is not None else None,
                    reorder_point=policy.reorder_point if policy is not None else None,
                    safety_stock=policy.safety_stock if policy is not None else None,
                    transaction_id=tx.id,
                    transaction_number=tx.transaction_number,
                    transaction_type=tx.transaction_type,
                    actor_user_id=actor_user_id,
                    occurred_at=now,
                )
                enqueue_outbox_event(self.repo.session, envelope)

            await self.repo.session.commit()
            await self.repo.session.refresh(balance)
            await self.repo.session.refresh(tx)
            tx.unit_of_measure = uom
        except IntegrityError as exc:
            await self.repo.session.rollback()
            if idempotency_key is not None:
                existing_after = await self.repo.get_transaction_by_idempotency_key(
                    organization_id, idempotency_key
                )
                if existing_after is not None:
                    return await self._build_replay_or_conflict(
                        existing_after,
                        material_id=material.id,
                        transaction_type=transaction_type,
                        adjustment_direction=adjustment_direction,
                        quantity=quantity,
                        stock_policy=material.stock_policy,
                        decimal_precision=uom.decimal_precision,
                    )
            raise exc
        except Exception:
            await self.repo.session.rollback()
            raise

        logger.info(
            "Inventory stock movement posted",
            transaction_number=tx.transaction_number,
            transaction_type=tx.transaction_type,
            adjustment_direction=tx.adjustment_direction,
            material_id=str(material.id),
            material_code=material.material_code,
            quantity_delta=str(quantity_delta),
            balance_after=str(new_balance),
            previous_status=previous_status.value,
            new_status=new_status.value,
            organization_id=str(organization_id),
            actor_user_id=str(actor_user_id),
        )
        return StockOperationResponse(
            transaction=self._to_transaction_out(tx),
            stock_balance=StockBalanceOut.model_validate(balance),
            stock_status=new_status,
            idempotent_replay=False,
        )

    # ── Public Stock Operations ───────────────────────────────────────────────

    async def receive_stock(
        self,
        organization_id: UUID,
        actor_user_id: UUID,
        payload: StockReceiptRequest,
        *,
        header_idempotency_key: str | None = None,
    ) -> StockOperationResponse:
        """Record a stock receipt increasing global on-hand stock."""
        idem_key = self._resolve_idempotency_key(payload.idempotency_key, header_idempotency_key)
        return await self._execute_movement(
            organization_id=organization_id,
            actor_user_id=actor_user_id,
            material_id=payload.material_id,
            transaction_type=TransactionType.RECEIPT,
            reason_code=TransactionReasonCode.RECEIPT,
            raw_quantity=payload.quantity,
            adjustment_direction=None,
            reason_text=payload.reason,
            reference_text=payload.reference_text,
            idempotency_key=idem_key,
        )

    async def issue_stock(
        self,
        organization_id: UUID,
        actor_user_id: UUID,
        payload: StockIssueRequest,
        *,
        header_idempotency_key: str | None = None,
    ) -> StockOperationResponse:
        """Record a stock issue decreasing global on-hand stock (blocks negative balance)."""
        idem_key = self._resolve_idempotency_key(payload.idempotency_key, header_idempotency_key)
        return await self._execute_movement(
            organization_id=organization_id,
            actor_user_id=actor_user_id,
            material_id=payload.material_id,
            transaction_type=TransactionType.ISSUE,
            reason_code=TransactionReasonCode.ISSUE,
            raw_quantity=payload.quantity,
            adjustment_direction=None,
            reason_text=payload.reason,
            reference_text=payload.reference_text,
            idempotency_key=idem_key,
        )

    async def return_stock(
        self,
        organization_id: UUID,
        actor_user_id: UUID,
        payload: StockReturnRequest,
        *,
        header_idempotency_key: str | None = None,
    ) -> StockOperationResponse:
        """Record a stock return increasing global on-hand stock."""
        idem_key = self._resolve_idempotency_key(payload.idempotency_key, header_idempotency_key)
        return await self._execute_movement(
            organization_id=organization_id,
            actor_user_id=actor_user_id,
            material_id=payload.material_id,
            transaction_type=TransactionType.RETURN,
            reason_code=TransactionReasonCode.RETURN,
            raw_quantity=payload.quantity,
            adjustment_direction=None,
            reason_text=payload.reason,
            reference_text=payload.reference_text,
            idempotency_key=idem_key,
        )

    async def adjust_stock(
        self,
        organization_id: UUID,
        actor_user_id: UUID,
        payload: StockAdjustmentRequest,
        *,
        header_idempotency_key: str | None = None,
    ) -> StockOperationResponse:
        """Record a controlled stock adjustment (INCREASE or DECREASE) with mandatory reason."""
        idem_key = self._resolve_idempotency_key(payload.idempotency_key, header_idempotency_key)
        return await self._execute_movement(
            organization_id=organization_id,
            actor_user_id=actor_user_id,
            material_id=payload.material_id,
            transaction_type=TransactionType.ADJUSTMENT,
            reason_code=TransactionReasonCode.ADJUSTMENT,
            raw_quantity=payload.quantity,
            adjustment_direction=payload.adjustment_direction,
            reason_text=payload.reason,
            reference_text=payload.reference_text,
            idempotency_key=idem_key,
        )

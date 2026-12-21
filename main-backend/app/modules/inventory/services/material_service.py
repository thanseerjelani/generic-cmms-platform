"""Service layer orchestrating Parts Inventory Material Master and Global Stock foundation."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from uuid import UUID

import structlog

from app.modules.inventory.code_generator import (
    generate_material_code,
    generate_transaction_number,
)
from app.modules.inventory.enums import (
    DEFAULT_UNIT_OF_MEASURE_CODE,
    DEFAULT_WEIGHT_UNIT_CODE,
    AdjustmentDirection,
    InventoryType,
    MaterialType,
    StockStatus,
    TransactionReasonCode,
    TransactionType,
)
from app.modules.inventory.exceptions import (
    InvalidWeightUnitError,
    MaterialCategoryInactiveError,
    MaterialCategoryNotFoundError,
    MaterialNotFoundError,
    MaterialUomLockedError,
    UnitOfMeasureInactiveError,
    UnitOfMeasureNotFoundError,
)
from app.modules.inventory.models.inventory_transaction import InventoryTransaction
from app.modules.inventory.models.material import Material
from app.modules.inventory.models.stock_balance import StockBalance
from app.modules.inventory.models.stock_policy import StockPolicy
from app.modules.inventory.models.unit_of_measure import UnitOfMeasure
from app.modules.inventory.repositories.material_category_repository import (
    MaterialCategoryRepository,
)
from app.modules.inventory.repositories.material_repository import MaterialRepository
from app.modules.inventory.repositories.uom_repository import UnitOfMeasureRepository
from app.modules.inventory.schemas.material import (
    MaterialCategorySummary,
    MaterialCreateRequest,
    MaterialDetailOut,
    MaterialListItemOut,
    MaterialListResponse,
    MaterialStockOut,
    MaterialUpdateRequest,
    StockBalanceOut,
    StockPolicyOut,
    UomSummary,
)
from app.modules.inventory.schemas.transaction import (
    InventoryTransactionListResponse,
    InventoryTransactionOut,
)
from app.modules.inventory.services.material_deletion import cascade_delete_materials
from app.modules.inventory.services.stock_status_service import StockStatusService
from app.modules.inventory.validators import (
    validate_quantity_precision,
    validate_stock_policy_bounds,
)

logger = structlog.get_logger(__name__)

_POLICY_FIELDS: frozenset[str] = frozenset(
    {"minimum_quantity", "maximum_quantity", "reorder_point", "safety_stock"}
)


class MaterialService:
    """Core domain service for Material Master, Global Stock Balance, Policies & Opening Ledger."""

    def __init__(
        self,
        repo: MaterialRepository,
        category_repo: MaterialCategoryRepository,
        uom_repo: UnitOfMeasureRepository,
    ) -> None:
        self.repo = repo
        self.category_repo = category_repo
        self.uom_repo = uom_repo

    # ── Converters ────────────────────────────────────────────────────────────

    @staticmethod
    def _to_list_item(material: Material) -> MaterialListItemOut:
        on_hand = (
            material.stock_balance.on_hand_quantity
            if material.stock_balance is not None
            else Decimal("0")
        )
        policy = material.stock_policy
        status = StockStatusService.evaluate_from_policy(
            on_hand_quantity=on_hand,
            stock_policy=policy,
            decimal_precision=material.unit_of_measure.decimal_precision,
        )
        return MaterialListItemOut(
            id=material.id,
            organization_id=material.organization_id,
            material_code=material.material_code,
            material_name=material.material_name,
            inventory_type=InventoryType(material.inventory_type),
            material_type=MaterialType(material.material_type),
            category=MaterialCategorySummary.model_validate(material.category),
            unit_of_measure=UomSummary.model_validate(material.unit_of_measure),
            dimensions=material.dimensions,
            on_hand_quantity=on_hand,
            minimum_quantity=policy.minimum_quantity if policy is not None else None,
            maximum_quantity=policy.maximum_quantity if policy is not None else None,
            reorder_point=policy.reorder_point if policy is not None else None,
            safety_stock=policy.safety_stock if policy is not None else None,
            stock_status=status,
            is_critical=material.is_critical,
            is_repairable=material.is_repairable,
            is_hazardous=material.is_hazardous,
            is_active=material.is_active,
            created_at=material.created_at,
            updated_at=material.updated_at,
        )

    @staticmethod
    def _to_detail_out(material: Material) -> MaterialDetailOut:
        if material.stock_balance is None:
            raise RuntimeError(
                f"Data integrity error: Material '{material.id}' is missing global stock balance."
            )
        on_hand = material.stock_balance.on_hand_quantity
        policy = material.stock_policy
        status = StockStatusService.evaluate_from_policy(
            on_hand_quantity=on_hand,
            stock_policy=policy,
            decimal_precision=material.unit_of_measure.decimal_precision,
        )
        return MaterialDetailOut(
            id=material.id,
            organization_id=material.organization_id,
            material_code=material.material_code,
            material_name=material.material_name,
            description=material.description,
            inventory_type=InventoryType(material.inventory_type),
            material_type=MaterialType(material.material_type),
            category=MaterialCategorySummary.model_validate(material.category),
            unit_of_measure=UomSummary.model_validate(material.unit_of_measure),
            weight=material.weight,
            weight_unit=UomSummary.model_validate(material.weight_unit),
            dimensions=material.dimensions,
            technical_specifications=material.technical_specifications,
            is_critical=material.is_critical,
            is_repairable=material.is_repairable,
            is_hazardous=material.is_hazardous,
            is_active=material.is_active,
            on_hand_quantity=on_hand,
            minimum_quantity=policy.minimum_quantity if policy is not None else None,
            maximum_quantity=policy.maximum_quantity if policy is not None else None,
            reorder_point=policy.reorder_point if policy is not None else None,
            safety_stock=policy.safety_stock if policy is not None else None,
            stock_status=status,
            stock_balance=StockBalanceOut.model_validate(material.stock_balance),
            stock_policy=(
                StockPolicyOut.model_validate(policy) if policy is not None else None
            ),
            created_by_user_id=material.created_by_user_id,
            updated_by_user_id=material.updated_by_user_id,
            created_at=material.created_at,
            updated_at=material.updated_at,
        )

    @staticmethod
    def _to_stock_out(material: Material) -> MaterialStockOut:
        if material.stock_balance is None:
            raise RuntimeError(
                f"Data integrity error: Material '{material.id}' is missing global stock balance."
            )
        on_hand = material.stock_balance.on_hand_quantity
        policy = material.stock_policy
        status = StockStatusService.evaluate_from_policy(
            on_hand_quantity=on_hand,
            stock_policy=policy,
            decimal_precision=material.unit_of_measure.decimal_precision,
        )
        return MaterialStockOut(
            material_id=material.id,
            material_code=material.material_code,
            material_name=material.material_name,
            unit_of_measure=UomSummary.model_validate(material.unit_of_measure),
            on_hand_quantity=on_hand,
            minimum_quantity=policy.minimum_quantity if policy is not None else None,
            maximum_quantity=policy.maximum_quantity if policy is not None else None,
            reorder_point=policy.reorder_point if policy is not None else None,
            safety_stock=policy.safety_stock if policy is not None else None,
            stock_status=status,
            stock_balance=StockBalanceOut.model_validate(material.stock_balance),
            stock_policy=(
                StockPolicyOut.model_validate(policy) if policy is not None else None
            ),
        )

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

    # ── Reference Resolvers ───────────────────────────────────────────────────

    async def _resolve_active_category(
        self,
        organization_id: UUID,
        category_id: UUID,
    ) -> UUID:
        category = await self.category_repo.get_by_id(organization_id, category_id)
        if category is None:
            raise MaterialCategoryNotFoundError(
                f"Material category '{category_id}' was not found in this organization."
            )
        if not category.is_active:
            raise MaterialCategoryInactiveError(
                f"Material category '{category.name}' is inactive and cannot be assigned."
            )
        return category.id

    async def _resolve_active_uom(
        self,
        uom_id: UUID | None,
        *,
        default_code: str,
        field_label: str,
        weight_only: bool = False,
    ) -> UnitOfMeasure:
        if uom_id is None:
            uom = await self.uom_repo.get_by_code(default_code)
            if uom is None:
                raise UnitOfMeasureNotFoundError(
                    f"Default {field_label} '{default_code}' is not configured."
                )
        else:
            uom = await self.uom_repo.get_by_id(uom_id)
            if uom is None:
                raise UnitOfMeasureNotFoundError(
                    f"{field_label} '{uom_id}' was not found."
                )

        if not uom.is_active:
            raise UnitOfMeasureInactiveError(
                f"{field_label} '{uom.code}' is inactive and cannot be assigned."
            )
        if weight_only and uom.unit_type != "WEIGHT":
            raise InvalidWeightUnitError(
                f"{field_label} '{uom.code}' is not a weight unit (e.g. KG, G, LB, OZ, TON)."
            )
        return uom

    # ── Operations ────────────────────────────────────────────────────────────

    async def create_material(
        self,
        organization_id: UUID,
        actor_user_id: UUID,
        payload: MaterialCreateRequest,
    ) -> MaterialDetailOut:
        """Atomically create Material, global StockBalance, optional StockPolicy,
        and opening RECEIPT transaction (only when opening_stock_quantity > 0).
        """
        # 1. Validate category & UOMs before taking a sequence value
        category_id = await self._resolve_active_category(organization_id, payload.category_id)
        uom = await self._resolve_active_uom(
            payload.unit_of_measure_id,
            default_code=DEFAULT_UNIT_OF_MEASURE_CODE,
            field_label="Unit of measure",
        )
        weight_uom = await self._resolve_active_uom(
            payload.weight_unit_id,
            default_code=DEFAULT_WEIGHT_UNIT_CODE,
            field_label="Weight unit",
            weight_only=True,
        )

        # 2. Validate decimal precisions and stock policy bounds
        opening_qty = validate_quantity_precision(
            payload.opening_stock_quantity,
            decimal_precision=uom.decimal_precision,
            field_label="Opening stock quantity",
            uom_code=uom.code,
        )

        weight: Decimal | None = None
        if payload.weight is not None:
            weight = validate_quantity_precision(
                payload.weight,
                decimal_precision=weight_uom.decimal_precision,
                field_label="Weight",
                uom_code=weight_uom.code,
            )

        min_q, max_q, reorder_q, safety_q = validate_stock_policy_bounds(
            minimum_quantity=payload.minimum_quantity,
            maximum_quantity=payload.maximum_quantity,
            reorder_point=payload.reorder_point,
            safety_stock=payload.safety_stock,
            decimal_precision=uom.decimal_precision,
            uom_code=uom.code,
        )
        has_policy = any(v is not None for v in (min_q, max_q, reorder_q, safety_q))

        # 3. Single atomic DB transaction
        try:
            if payload.material_code:
                existing_code_res = await self.repo.session.execute(
                    select(Material.id).where(Material.material_code == payload.material_code)
                )
                if existing_code_res.scalar_one_or_none() is not None:
                    raise MaterialNameConflictError(
                        f"Material code '{payload.material_code}' already exists."
                    )
                material_code = payload.material_code
            else:
                material_code = await generate_material_code(self.repo.session)
            material = Material(
                material_code=material_code,
                organization_id=organization_id,
                material_name=payload.material_name,
                description=payload.description,
                inventory_type=payload.inventory_type.value,
                category_id=category_id,
                material_type=payload.material_type.value,
                unit_of_measure_id=uom.id,
                weight=weight,
                weight_unit_id=weight_uom.id,
                dimensions=payload.dimensions,
                technical_specifications=payload.technical_specifications,
                is_critical=payload.is_critical,
                is_repairable=payload.is_repairable,
                is_hazardous=payload.is_hazardous,
                is_active=payload.is_active,
                created_by_user_id=actor_user_id,
                updated_by_user_id=actor_user_id,
            )
            await self.repo.create_material(material)

            # Exactly one global stock balance row per material (even when opening stock == 0)
            balance = StockBalance(
                material_id=material.id,
                on_hand_quantity=opening_qty,
                version=1,
            )
            await self.repo.create_stock_balance(balance)

            if has_policy:
                policy = StockPolicy(
                    material_id=material.id,
                    minimum_quantity=min_q,
                    maximum_quantity=max_q,
                    reorder_point=reorder_q,
                    safety_stock=safety_q,
                    created_by_user_id=actor_user_id,
                    updated_by_user_id=actor_user_id,
                )
                await self.repo.create_stock_policy(policy)

            # Create immutable opening RECEIPT ledger row ONLY when opening stock > 0
            if opening_qty > Decimal("0"):
                tx_number = await generate_transaction_number(self.repo.session)
                opening_tx = InventoryTransaction(
                    transaction_number=tx_number,
                    organization_id=organization_id,
                    material_id=material.id,
                    transaction_type=TransactionType.RECEIPT.value,
                    adjustment_direction=None,
                    quantity=opening_qty,
                    quantity_delta=opening_qty,
                    balance_after=opening_qty,
                    unit_of_measure_id=uom.id,
                    reason_code=TransactionReasonCode.OPENING_BALANCE.value,
                    reason_text="Opening stock recorded at material creation.",
                    reference_text=None,
                    idempotency_key=None,
                    created_by_user_id=actor_user_id,
                )
                await self.repo.create_transaction(opening_tx)

            await self.repo.session.commit()
        except Exception:
            await self.repo.session.rollback()
            raise

        reloaded = await self.repo.get_by_id(
            organization_id,
            material.id,
            populate_existing=True,
        )
        if reloaded is None:
            raise RuntimeError("Failed to reload newly created material.")

        logger.info(
            "Material created",
            material_id=str(reloaded.id),
            material_code=reloaded.material_code,
            organization_id=str(organization_id),
            opening_stock_quantity=str(opening_qty),
            actor_user_id=str(actor_user_id),
        )
        return self._to_detail_out(reloaded)

    async def list_materials(
        self,
        organization_id: UUID,
        *,
        search: str | None = None,
        category_id: UUID | None = None,
        material_type: MaterialType | None = None,
        inventory_type: InventoryType | None = None,
        is_active: bool | None = None,
        is_critical: bool | None = None,
        is_hazardous: bool | None = None,
        stock_status: StockStatus | None = None,
        page: int = 1,
        page_size: int = 25,
    ) -> MaterialListResponse:
        """List materials with search, filtering, and pagination."""
        items, total = await self.repo.list_materials(
            organization_id,
            search=search,
            category_id=category_id,
            material_type=material_type.value if material_type is not None else None,
            inventory_type=inventory_type.value if inventory_type is not None else None,
            is_active=is_active,
            is_critical=is_critical,
            is_hazardous=is_hazardous,
            stock_status=stock_status.value if stock_status is not None else None,
            page=page,
            page_size=page_size,
        )
        return MaterialListResponse(
            items=[self._to_list_item(m) for m in items],
            total=total,
            page=page,
            page_size=page_size,
        )

    async def get_material(
        self,
        organization_id: UUID,
        material_id: UUID,
    ) -> MaterialDetailOut:
        """Retrieve complete material details within the caller's organization."""
        material = await self.repo.get_by_id(organization_id, material_id)
        if material is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")
        return self._to_detail_out(material)

    async def update_material(
        self,
        organization_id: UUID,
        material_id: UUID,
        actor_user_id: UUID,
        payload: MaterialUpdateRequest,
    ) -> MaterialDetailOut:
        """Update material master attributes and optional stock policy thresholds.

        Never modifies material_code, never edits on_hand_quantity, and never
        creates stock transactions.
        """
        material = await self.repo.get_by_id(organization_id, material_id)
        if material is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")

        fields = payload.model_fields_set

        if "material_name" in fields and payload.material_name is not None:
            material.material_name = payload.material_name
        if "description" in fields:
            material.description = payload.description
        if "inventory_type" in fields and payload.inventory_type is not None:
            material.inventory_type = payload.inventory_type.value
        if "material_type" in fields and payload.material_type is not None:
            material.material_type = payload.material_type.value
        if "dimensions" in fields:
            material.dimensions = payload.dimensions
        if "technical_specifications" in fields:
            material.technical_specifications = payload.technical_specifications
        if "is_critical" in fields and payload.is_critical is not None:
            material.is_critical = payload.is_critical
        if "is_repairable" in fields and payload.is_repairable is not None:
            material.is_repairable = payload.is_repairable
        if "is_hazardous" in fields and payload.is_hazardous is not None:
            material.is_hazardous = payload.is_hazardous

        if "category_id" in fields and payload.category_id is not None:
            if payload.category_id != material.category_id:
                material.category_id = await self._resolve_active_category(
                    organization_id, payload.category_id
                )

        # Resolve effective UOM (prevent UOM change if stock or ledger entries exist)
        effective_uom = material.unit_of_measure
        if (
            "unit_of_measure_id" in fields
            and payload.unit_of_measure_id is not None
            and payload.unit_of_measure_id != material.unit_of_measure_id
        ):
            on_hand = (
                material.stock_balance.on_hand_quantity
                if material.stock_balance is not None
                else Decimal("0")
            )
            has_tx = await self.repo.has_transactions(organization_id, material.id)
            if on_hand > Decimal("0") or has_tx:
                raise MaterialUomLockedError()
            effective_uom = await self._resolve_active_uom(
                payload.unit_of_measure_id,
                default_code=DEFAULT_UNIT_OF_MEASURE_CODE,
                field_label="Unit of measure",
            )
            material.unit_of_measure_id = effective_uom.id

        # Resolve effective weight unit
        effective_weight_uom = material.weight_unit
        if (
            "weight_unit_id" in fields
            and payload.weight_unit_id is not None
            and payload.weight_unit_id != material.weight_unit_id
        ):
            effective_weight_uom = await self._resolve_active_uom(
                payload.weight_unit_id,
                default_code=DEFAULT_WEIGHT_UNIT_CODE,
                field_label="Weight unit",
                weight_only=True,
            )
            material.weight_unit_id = effective_weight_uom.id

        if "weight" in fields or ("weight_unit_id" in fields and material.weight is not None):
            target_weight = payload.weight if "weight" in fields else material.weight
            material.weight = (
                validate_quantity_precision(
                    target_weight,
                    decimal_precision=effective_weight_uom.decimal_precision,
                    field_label="Weight",
                    uom_code=effective_weight_uom.code,
                )
                if target_weight is not None
                else None
            )

        # Update or create optional global stock policy
        policy_touched = bool(fields & _POLICY_FIELDS) or (
            "unit_of_measure_id" in fields and material.stock_policy is not None
        )
        if policy_touched:
            existing_policy = material.stock_policy
            raw_min = (
                payload.minimum_quantity
                if "minimum_quantity" in fields
                else (existing_policy.minimum_quantity if existing_policy else None)
            )
            raw_max = (
                payload.maximum_quantity
                if "maximum_quantity" in fields
                else (existing_policy.maximum_quantity if existing_policy else None)
            )
            raw_reorder = (
                payload.reorder_point
                if "reorder_point" in fields
                else (existing_policy.reorder_point if existing_policy else None)
            )
            raw_safety = (
                payload.safety_stock
                if "safety_stock" in fields
                else (existing_policy.safety_stock if existing_policy else None)
            )

            min_q, max_q, reorder_q, safety_q = validate_stock_policy_bounds(
                minimum_quantity=raw_min,
                maximum_quantity=raw_max,
                reorder_point=raw_reorder,
                safety_stock=raw_safety,
                decimal_precision=effective_uom.decimal_precision,
                uom_code=effective_uom.code,
            )

            now = datetime.now(timezone.utc)
            if existing_policy is not None:
                existing_policy.minimum_quantity = min_q
                existing_policy.maximum_quantity = max_q
                existing_policy.reorder_point = reorder_q
                existing_policy.safety_stock = safety_q
                existing_policy.updated_by_user_id = actor_user_id
                existing_policy.updated_at = now
            elif any(v is not None for v in (min_q, max_q, reorder_q, safety_q)):
                new_policy = StockPolicy(
                    material_id=material.id,
                    minimum_quantity=min_q,
                    maximum_quantity=max_q,
                    reorder_point=reorder_q,
                    safety_stock=safety_q,
                    created_by_user_id=actor_user_id,
                    updated_by_user_id=actor_user_id,
                )
                await self.repo.create_stock_policy(new_policy)

        material.updated_by_user_id = actor_user_id
        material.updated_at = datetime.now(timezone.utc)

        try:
            await self.repo.session.commit()
        except Exception:
            await self.repo.session.rollback()
            raise

        reloaded = await self.repo.get_by_id(
            organization_id,
            material.id,
            populate_existing=True,
        )
        if reloaded is None:
            raise RuntimeError("Failed to reload updated material.")

        logger.info(
            "Material updated",
            material_id=str(reloaded.id),
            material_code=reloaded.material_code,
            organization_id=str(organization_id),
            actor_user_id=str(actor_user_id),
        )
        return self._to_detail_out(reloaded)

    async def activate_material(
        self,
        organization_id: UUID,
        material_id: UUID,
        actor_user_id: UUID,
    ) -> MaterialDetailOut:
        """Activate a material (idempotent)."""
        material = await self.repo.get_by_id(organization_id, material_id)
        if material is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")

        if not material.is_active:
            material.is_active = True
            material.updated_by_user_id = actor_user_id
            material.updated_at = datetime.now(timezone.utc)
            await self.repo.session.commit()
            reloaded = await self.repo.get_by_id(
                organization_id,
                material.id,
                populate_existing=True,
            )
            if reloaded is not None:
                material = reloaded
            logger.info(
                "Material activated",
                material_id=str(material.id),
                material_code=material.material_code,
                organization_id=str(organization_id),
                actor_user_id=str(actor_user_id),
            )

        return self._to_detail_out(material)

    async def deactivate_material(
        self,
        organization_id: UUID,
        material_id: UUID,
        actor_user_id: UUID,
    ) -> MaterialDetailOut:
        """Deactivate a material without hard-deleting (idempotent)."""
        material = await self.repo.get_by_id(organization_id, material_id)
        if material is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")

        if material.is_active:
            material.is_active = False
            material.updated_by_user_id = actor_user_id
            material.updated_at = datetime.now(timezone.utc)
            await self.repo.session.commit()
            reloaded = await self.repo.get_by_id(
                organization_id,
                material.id,
                populate_existing=True,
            )
            if reloaded is not None:
                material = reloaded
            logger.info(
                "Material deactivated",
                material_id=str(material.id),
                material_code=material.material_code,
                organization_id=str(organization_id),
                actor_user_id=str(actor_user_id),
            )

        return self._to_detail_out(material)

    async def get_material_stock(
        self,
        organization_id: UUID,
        material_id: UUID,
    ) -> MaterialStockOut:
        """Return single global stock balance and configured thresholds for a material."""
        material = await self.repo.get_by_id(organization_id, material_id)
        if material is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")
        return self._to_stock_out(material)

    async def list_material_transactions(
        self,
        organization_id: UUID,
        material_id: UUID,
        *,
        page: int = 1,
        page_size: int = 25,
    ) -> InventoryTransactionListResponse:
        """Return paginated immutable transaction history for a material."""
        material = await self.repo.get_by_id(organization_id, material_id)
        if material is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")

        items, total = await self.repo.list_transactions(
            organization_id,
            material_id,
            page=page,
            page_size=page_size,
        )
        return InventoryTransactionListResponse(
            items=[self._to_transaction_out(tx) for tx in items],
            total=total,
            page=page,
            page_size=page_size,
        )

    async def delete_material(
        self,
        organization_id: UUID,
        material_id: UUID,
        actor_user_id: UUID,
    ) -> None:
        """Hard-delete a material and cascade dependent stock, request, and issue rows."""
        material = await self.repo.get_by_id(organization_id, material_id)
        if material is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")

        material_code = material.material_code
        await cascade_delete_materials(self.repo.session, organization_id, [material_id])
        await self.repo.session.commit()
        logger.info(
            "Material deleted",
            material_id=str(material_id),
            material_code=material_code,
            organization_id=str(organization_id),
            actor_user_id=str(actor_user_id),
        )

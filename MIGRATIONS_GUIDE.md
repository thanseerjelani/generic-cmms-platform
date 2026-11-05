# Team Database Migrations Guide

> **Generic CMMS Platform — Engineering Standards**  
> **Target Framework:** PostgreSQL 16 + Alembic + SQLAlchemy 2.0  
> **Current Head Revision:** `0007_rename_operator_technician_to_technician`  
> **Next Sequential Revision:** `0008_<feature_description>`

---

## 1. Overview & Core Philosophy

In Generic CMMS, database schema changes are managed exclusively through version-controlled, additive Alembic migrations.

As our engineering team grows, coordinating database migrations across concurrent feature branches is critical to prevent schema drift, multiple-head conflicts, and deployment downtime.

### Core Principles
1. **Linear History with Rebase Discipline**: We maintain a single, strictly sequential migration chain (`0001` → `0002` → ... → `0007` → `0008` → ...). No branching diamond merges.
2. **Strict Immutability**: Once a migration is merged into `main`, it is **immutable**. It must never be edited, deleted, or reordered.
3. **Additive-First Schema Design**: Database changes must be non-destructive. Never drop or rename columns without a staged deprecation cycle.
4. **Mandatory Rollback Verification**: Every migration must implement and test a working `downgrade()` function before code review.

---

## 2. The Team Coordination Challenge: "Multiple Heads"

When multiple developers work in parallel on feature branches branched from the same revision (`0007`), both will independently set their `down_revision = "0007"`.

```text
               ┌──> 0008_work_orders (Developer A)
0007_technician
               └──> 0008_inventory   (Developer B)
```

If both branches merge into `main`, Alembic discovers **multiple heads** and execution halts:
```text
Multiple head revisions are present for given argument 'head'; please use 'heads' or specify a revision...
```

### Team Resolution Policy: The "Second Merge Rebases" Rule
> **"The developer whose Pull Request merges second is responsible for rebasing their migration onto the new latest head."**

If Developer A merges `0008_work_orders.py`:
1. Developer B pulls the latest `main`.
2. Developer B renames their migration file to `0009_inventory.py`.
3. Inside `0009_inventory.py`, Developer B sets:
   ```python
   revision: str = '0009'
   down_revision: str | None = '0008'
   ```
4. Developer B executes the local test loop (`downgrade` → `upgrade`), and then pushes.

---

## 3. Migration File Standards & Conventions

All migration files live in `main-backend/migrations/versions/`.

### File Naming Convention
```text
<4-digit-sequence>_<snake_case_description>.py
```
Examples:
- `0007_rename_operator_technician_to_technician.py`
- `0008_create_work_orders_table.py`
- `0009_add_inventory_stock_levels.py`

### Migration Header Structure
```python
"""<short_description>

Revision ID: <4-digit-sequence>
Revises: <previous-4-digit-sequence>
Create Date: YYYY-MM-DD HH:MM:SS
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: tuple[str, ...] | None = None
depends_on: tuple[str, ...] | None = None
```

---

## 4. Teammate Development Playbook (Step-by-Step)

Follow this step-by-step workflow for any database change.

```mermaid
flowchart TD
    A["1. Pull latest main & upgrade local DB"] --> B["2. Update SQLAlchemy Models in app/"]
    B --> C["3. Generate or Author Migration"]
    C --> D["4. Inspect & Refine Migration File"]
    D --> E["5. Run Local 3-Step Test Loop"]
    E --> F{"Passes 3-Step Loop?"}
    F -- No --> D
    F -- Yes --> G["6. Open PR"]
    G --> H{"Conflicts on main?"}
    H -- Yes (New head merged) --> I["Rebase migration onto new head"]
    I --> E
    H -- No --> J["Merge PR"]
```

### Step 1: Sync with `main` before starting
Ensure your local database is at the current head:
```powershell
git checkout main
git pull origin main

# Activate backend virtualenv
main-backend\.venv\Scripts\Activate.ps1

# Upgrade local database to current head
alembic -c main-backend/alembic.ini upgrade head
```

### Step 2: Create a feature branch and update SQLAlchemy models
Make your model changes under `main-backend/app/modules/<module>/models/`.

### Step 3: Create the migration
You can generate a draft with autogenerate:
```powershell
alembic -c main-backend/alembic.ini revision --autogenerate -m "create_work_orders_table"
```
Or create a blank migration template:
```powershell
alembic -c main-backend/alembic.ini revision -m "seed_work_order_permissions"
```

### Step 4: Inspect and refine the migration file
Rename the generated file to match the sequential format (e.g. `0008_create_work_orders_table.py`), and verify:
- Sequence IDs match: `revision = '0008'`, `down_revision = '0007'`.
- No unintentional table or column drops.
- Column types, nullability, defaults, and foreign keys are explicitly stated.

> [!WARNING]
> **Alembic Autogenerate Blind Spots**:
> - **Column/Table Renames**: Alembic detects these as a `DROP COLUMN` followed by `ADD COLUMN`, which **destroys all existing data**! You must manually write `op.alter_column(..., new_column_name=...)`.
> - **Enum Changes**: Adding a value to a PostgreSQL `ENUM` requires raw SQL (`ALTER TYPE ... ADD VALUE ...`).
> - **Check Constraints & Indexes**: Always verify index names follow naming conventions (`ix_<table_name>_<column_name>`).
> - **Data Migrations**: Autogenerate only detects schema DDL, never data inserts or updates.

### Step 5: The Mandatory 3-Step Local Test Loop
Before opening a Pull Request, run this validation sequence on your local test database:

```powershell
# 1. Apply the upgrade
alembic -c main-backend/alembic.ini upgrade head

# 2. Test the rollback
alembic -c main-backend/alembic.ini downgrade -1

# 3. Re-apply the upgrade
alembic -c main-backend/alembic.ini upgrade head
```

> [!IMPORTANT]
> If `downgrade -1` fails or leaves residual tables/columns, the migration is defective. Fix the `downgrade()` function before submitting for review.

### Step 6: Pre-Merge Head Check
Before merging your PR into `main`, verify no other developer merged a migration in the meantime:
```powershell
git fetch origin main
alembic -c main-backend/alembic.ini heads
```
- If output shows **one head**: You are good to merge!
- If output shows **multiple heads**: Follow Section 5 below.

---

## 5. Resolving Migration Conflicts (Multiple Heads)

If another PR merged revision `0008` while your PR (`0008_inventory.py`) was in review:

1. **Rebase your branch on `main`**:
   ```powershell
   git fetch origin main
   git rebase origin/main
   ```
2. **Renumber your migration file**:
   Rename `0008_inventory.py` → `0009_inventory.py`.
3. **Update the file header**:
   ```python
   # In 0009_inventory.py
   revision: str = "0009"
   down_revision: str | None = "0008"  # Point to the newly merged migration
   ```
4. **Re-run the test loop**:
   ```powershell
   alembic -c main-backend/alembic.ini upgrade head
   alembic -c main-backend/alembic.ini downgrade -1
   alembic -c main-backend/alembic.ini upgrade head
   ```
5. **Push your rebased branch**:
   ```powershell
   git push --force-with-lease origin <your-branch>
   ```

---

## 6. Schema Design & Migration Invariants

### 1. PostgreSQL Naming Conventions
Follow standardized snake_case naming for all database objects:
- **Tables**: Plural snake_case (`core.users`, `core.teams`, `work_orders.orders`).
- **Primary Keys**: `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`.
- **Foreign Keys**: `fk_<source_table>_<target_table>_<source_column>`.
- **Unique Constraints**: `uq_<table_name>_<column_name>`.
- **Indexes**: `ix_<table_name>_<column_name>`.

### 2. Multi-Site & Organization Scoping
Generic CMMS is an independently deployed, on-premises solution partitioned by organizational scope:
- Use `organization_id UUID REFERENCES core.organizations(id)` for operational entities.
- Never introduce SaaS multi-tenancy abstractions or `tenant_id` columns.

### 3. Safe Schema Modification Strategies (Additive Changes)
When modifying tables in active use:
- **Adding a Required Column**: Add as `nullable=True`, backfill existing rows, then alter to `nullable=False`.
- **Dropping a Column**:
  1. Phase 1: Mark column deprecated in application code, stop writing to it.
  2. Phase 2: In a subsequent release, drop the column via migration.

### 4. Seed Data & Idempotent DML
For system roles, permissions, or initial lookup values:
- Use defensive checks (`IF NOT EXISTS` or queries checking existing keys).
- Never unconditionally insert hardcoded keys that could collide with existing data.

---

## 7. CI/CD Automated Guardrails

Our CI pipeline (`.github/workflows/ci-python.yml`) enforces the following gates on every Pull Request:

1. **Single Head Check**:
   Verifies that `alembic heads` reports exactly **one** head revision. If multiple heads exist, the build fails.
2. **Fresh Installation Smoke Test**:
   Spins up an ephemeral PostgreSQL test container and executes the entire migration chain from scratch (`base` → `head`) to guarantee new environments can be provisioned cleanly.
3. **Rollback Smoke Test**:
   Executes `alembic downgrade -1` followed by `alembic upgrade head` to ensure rollback safety.

---

## 8. Common Alembic Commands Quick Reference

All commands run from the project root using the backend configuration:

| Action | Command |
|---|---|
| Check current database revision | `alembic -c main-backend/alembic.ini current` |
| Check latest migration head(s) | `alembic -c main-backend/alembic.ini heads` |
| View revision history tree | `alembic -c main-backend/alembic.ini history --verbose` |
| Upgrade to latest head | `alembic -c main-backend/alembic.ini upgrade head` |
| Rollback by one revision | `alembic -c main-backend/alembic.ini downgrade -1` |
| Rollback to a specific revision | `alembic -c main-backend/alembic.ini downgrade 0006` |
| Create blank migration | `alembic -c main-backend/alembic.ini revision -m "description"` |
| Autogenerate migration from models | `alembic -c main-backend/alembic.ini revision --autogenerate -m "description"` |

---

*Keep this guide updated as new milestones and schema domains are introduced.*


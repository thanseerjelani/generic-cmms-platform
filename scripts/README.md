# Repository-level scripts

Place scripts that operate across multiple folders here: repository validation, release packaging, scaffold checks and developer bootstrap. Keep service-only jobs inside the relevant service. Scripts should support safe reruns and document required environment variables.

## Truncate DB data (local setup/login testing)

Clears **all rows** in the `core` schema without dropping tables/columns, then reseeds system roles/permissions so `/register` works again.

```bash
# Preview tables
python scripts/truncate_db_data.py --dry-run

# Actually truncate (uses root .env POSTGRES_* values)
python scripts/truncate_db_data.py --yes
```

Requires `psycopg` (`pip install 'psycopg[binary]'` if needed).

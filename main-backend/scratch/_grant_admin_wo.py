from sqlalchemy import create_engine, text

from app.core.config import get_settings

perms = [
    "work_orders.read",
    "work_orders.create",
    "work_orders.assign",
    "work_orders.approve",
    "work_orders.start",
    "work_orders.complete",
    "work_orders.verify",
    "work_orders.close",
    "work_orders.update",
    "work_orders.cancel",
]

url = get_settings().sync_database_url
eng = create_engine(url)
with eng.begin() as conn:
    for p in perms:
        conn.execute(
            text(
                """
                INSERT INTO core.role_permissions (role_id, permission_id)
                SELECT r.id, p.id
                FROM core.roles r
                JOIN core.permissions p ON p.code = :perm_code
                WHERE r.code = 'ADMIN'
                ON CONFLICT (role_id, permission_id) DO NOTHING
                """
            ),
            {"perm_code": p},
        )
    rows = conn.execute(
        text(
            """
            SELECT p.code FROM core.role_permissions rp
            JOIN core.roles r ON r.id = rp.role_id
            JOIN core.permissions p ON p.id = rp.permission_id
            WHERE r.code = 'ADMIN' AND p.code LIKE 'work_orders.%'
            ORDER BY p.code
            """
        )
    ).fetchall()
    print("ADMIN work_orders perms:", [r[0] for r in rows])

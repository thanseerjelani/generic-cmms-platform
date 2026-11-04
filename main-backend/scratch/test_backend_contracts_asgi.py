import asyncio
import httpx
from app.main import create_app

from app.database.session import init_engine
from app.core.config import get_settings
init_engine(get_settings())
app = create_app()

print("=" * 85)
print("FASTAPI ASGI IN-MEMORY CONTRACT INTEGRATION AUDIT")
print("=" * 85)

endpoints_to_probe = [
    ("GET", "/api/v1/organization"),
    ("PATCH", "/api/v1/organization"),
    ("GET", "/api/v1/organization/settings"),
    ("PATCH", "/api/v1/organization/settings"),
    ("POST", "/api/v1/auth/password/change"),
    ("GET", "/api/v1/departments"),
    ("POST", "/api/v1/departments"),
    ("DELETE", "/api/v1/departments/00000000-0000-0000-0000-000000000000"),
    ("GET", "/api/v1/shifts"),
    ("POST", "/api/v1/shifts"),
    ("DELETE", "/api/v1/shifts/00000000-0000-0000-0000-000000000000"),
    ("GET", "/api/v1/teams"),
    ("POST", "/api/v1/teams"),
    ("PUT", "/api/v1/teams/00000000-0000-0000-0000-000000000000/lead"),
    ("POST", "/api/v1/teams/00000000-0000-0000-0000-000000000000/members"),
    ("DELETE", "/api/v1/teams/00000000-0000-0000-0000-000000000000/members/00000000-0000-0000-0000-000000000000"),
    ("GET", "/api/v1/users"),
    ("GET", "/api/v1/users/invitations"),
    ("POST", "/api/v1/users/invitations"),
    ("POST", "/api/v1/users/00000000-0000-0000-0000-000000000000/roles"),
    ("DELETE", "/api/v1/users/00000000-0000-0000-0000-000000000000/roles/SUPERVISOR"),
]

async def run_checks():
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        for method, path in endpoints_to_probe:
            try:
                resp = await client.request(method, path)
                status = resp.status_code
                status_note = "OK (401 Auth Protected)" if status == 401 else f"STATUS {status}"
                print(f"[{method:<6}] {path:<65} -> {status_note}")
            except Exception as e:
                print(f"[{method:<6}] {path:<65} -> ERROR: {e}")

        print("\nVerifying /api/v1/setup/status...")
        resp = await client.get("/api/v1/setup/status")
        print(f"Setup status response ({resp.status_code}): {resp.json()}")

    print("=" * 85)

asyncio.run(run_checks())

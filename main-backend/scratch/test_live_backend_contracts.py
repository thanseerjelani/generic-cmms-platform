import httpx

BASE_URL = "http://127.0.0.1:8000"

print("=" * 80)
print("LIVE BACKEND CONTRACT INTEGRATION AUDIT")
print("=" * 80)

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

for method, path in endpoints_to_probe:
    url = f"{BASE_URL}{path}"
    try:
        resp = httpx.request(method, url)
        # Without credentials, these protected endpoints should return 401 Unauthorized (Not 404 or 405)
        status = resp.status_code
        status_note = "OK (401 Auth Protected)" if status == 401 else f"STATUS {status}"
        print(f"[{method:<6}] {path:<65} -> {status_note}")
    except Exception as e:
        print(f"[{method:<6}] {path:<65} -> ERROR: {e}")

print("\nVerifying /api/v1/setup/status...")
resp = httpx.get(f"{BASE_URL}/api/v1/setup/status")
print(f"Setup status response ({resp.status_code}): {resp.json()}")

print("=" * 80)

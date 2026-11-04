import ast
import os
import re

ROUTERS = [
    ("main-backend/app/modules/identity/router.py", "/api/v1"),
    ("main-backend/app/modules/identity/departments_router.py", "/api/v1"),
    ("main-backend/app/modules/identity/shifts_router.py", "/api/v1"),
    ("main-backend/app/modules/teams/router.py", "/api/v1"),
    ("main-backend/app/modules/users/router.py", "/api/v1"),
    ("main-backend/app/modules/access_control/router.py", "/api/v1"),
]

# We will regex scan route definitions and permissions
pattern = re.compile(r'@router\.(get|post|put|patch|delete)\(\s*["\']([^"\']*)["\']')
perm_pattern = re.compile(r'require_permission\(["\']([^"\']+)["\']\)')
dep_pattern = re.compile(r'Depends\(([^)]+)\)')

for rfile, prefix in ROUTERS:
    full_path = os.path.join("d:/Thanseer/generic-cmms-platform", rfile)
    with open(full_path, "r", encoding="utf-8") as f:
        content = f.read()
    
    # Check router prefix
    r_prefix_m = re.search(r'APIRouter\(prefix=["\']([^"\']+)["\']', content)
    sub_prefix = r_prefix_m.group(1) if r_prefix_m else ""
    
    print(f"\n=== {os.path.basename(rfile)} (subprefix: '{sub_prefix}') ===")
    
    # Split by @router
    blocks = re.split(r'\n(?=@router\.)', content)
    for block in blocks:
        route_m = pattern.search(block)
        if route_m:
            method = route_m.group(1).upper()
            route_path = route_m.group(2)
            full_route = f"{prefix}{sub_prefix}{route_path}"
            
            perms = perm_pattern.findall(block)
            other_deps = [d for d in dep_pattern.findall(block) if "require_permission" not in d and "_get_db" not in d and "get_settings" not in d and "DbSession" not in d]
            
            perm_str = ", ".join(perms) if perms else ("Depends: " + ", ".join(other_deps) if other_deps else "Public")
            print(f"{method:<7} {full_route:<45} -> {perm_str}")

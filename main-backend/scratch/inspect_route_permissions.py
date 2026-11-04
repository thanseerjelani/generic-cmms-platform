from app.main import create_app
from fastapi.routing import APIRoute

app = create_app()

print(f"{'METHOD':<7} {'PATH':<48} {'PERMISSIONS'}")
print("-" * 80)

print(f"Total routes: {len(app.router.routes)}")
for route in sorted(app.router.routes, key=lambda r: getattr(r, 'path', '')):
    if isinstance(route, APIRoute):
        methods = ",".join(sorted(route.methods - {"HEAD", "OPTIONS"}))
        deps = []
        for d in route.dependant.dependencies:
            fn = d.call
            fn_name = getattr(fn, '__name__', str(fn))
            closure = getattr(fn, '__closure__', None)
            if closure:
                vals = [c.cell_contents for c in closure if isinstance(c.cell_contents, str)]
                if vals:
                    fn_name = f"require_permission('{','.join(vals)}')"
            deps.append(fn_name)
        print(f"{methods:<7} {route.path:<48} {', '.join(deps) if deps else 'None'}")


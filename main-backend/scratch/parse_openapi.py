import json

with open('scratch/openapi_dump.json', 'r', encoding='utf-8-sig') as f:
    data = json.load(f)

print(f"{'METHOD':<7} {'PATH':<45} {'SUMMARY'}")
print("-" * 80)
for path, methods in sorted(data.get('paths', {}).items()):
    for method, meta in sorted(methods.items()):
        print(f"{method.upper():<7} {path:<45} {meta.get('summary', '')}")

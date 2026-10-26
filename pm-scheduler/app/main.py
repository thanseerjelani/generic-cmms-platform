"""Minimal application entry point for CMMS PM Scheduler."""
from fastapi import FastAPI

app = FastAPI(title="CMMS PM Scheduler")


@app.get("/health/live", tags=["health"])
def health_live() -> dict[str, str]:
    """Liveness check; readiness should additionally verify required dependencies."""
    return {"status": "ok"}

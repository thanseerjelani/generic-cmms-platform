"""Minimal application entry point for CMMS Condition Monitoring Service."""
from fastapi import FastAPI

app = FastAPI(title="CMMS Condition Monitoring Service")


@app.get("/health/live", tags=["health"])
def health_live() -> dict[str, str]:
    """Liveness check; readiness should additionally verify required dependencies."""
    return {"status": "ok"}

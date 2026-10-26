"""Minimal application entry point for CMMS Predictive Maintenance Service."""
from fastapi import FastAPI

app = FastAPI(title="CMMS Predictive Maintenance Service")


@app.get("/health/live", tags=["health"])
def health_live() -> dict[str, str]:
    """Liveness check; readiness should additionally verify required dependencies."""
    return {"status": "ok"}

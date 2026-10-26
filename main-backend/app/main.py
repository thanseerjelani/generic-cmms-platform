"""Minimal application entry point for CMMS Core Domain API."""
from fastapi import FastAPI

app = FastAPI(title="CMMS Core Domain API")


@app.get("/health/live", tags=["health"])
def health_live() -> dict[str, str]:
    """Liveness check; readiness should additionally verify required dependencies."""
    return {"status": "ok"}

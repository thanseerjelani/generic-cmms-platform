# Predictive maintenance

Owns inference requests/results, prediction lifecycle, confidence/RUL/failure-mode metadata and prediction feedback. Keep model runtime/dependencies isolated from Core. Persist model identity/version and relevant input provenance for traceability; predictions request Work Order creation through Core instead of inserting Work Orders.

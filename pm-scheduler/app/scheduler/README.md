# Scheduler runtime

Own schedule polling/timer integration, lock/leader behavior if multiple worker replicas are allowed, recurrence calculation, and missed-run recovery. PM occurrence generation must be idempotent across retries and restarts.

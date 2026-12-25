# restoregate rgpolicy001 recovery readiness policy

Fictional operational policy for a database service. READY requires a fresh, isolated, content-matching restore observation for each critical role of the exact snapshot. Database and configuration are independently required. Key recovery is a successful test of the recovery path, not key material. A mismatch or contradictory valid evidence blocks; missing, stale, wrong-snapshot, unavailable or malformed evidence holds. This is a sample rule, not a real-world safety guarantee.

RG_POLICY {"schema":"restoregate-policy-v1","requiredRoles":["database","configuration","key-recovery"],"maxAgeHours":72}

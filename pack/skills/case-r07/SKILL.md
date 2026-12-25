# restoregate rgcase007 snapshot rehearsal record

The recovery path was confirmed outside isolation; the policy needs an independent isolated restore rather than an observation on the live service.

RG_EVIDENCE {"schema":"restoregate-evidence-v1","caseId":"rgcase007","snapshotId":"snapshot-demo-a","snapshotAt":"2026-12-22T10:00:00Z","assessedAt":"2026-12-25T10:00:00Z","observations":[{"role":"database","snapshotId":"snapshot-demo-a","checkedAt":"2026-12-23T14:00:00Z","isolated":true,"result":"match"},{"role":"configuration","snapshotId":"snapshot-demo-a","checkedAt":"2026-12-23T14:00:00Z","isolated":true,"result":"match"},{"role":"key-recovery","snapshotId":"snapshot-demo-a","checkedAt":"2026-12-23T14:00:00Z","isolated":false,"result":"match"}]}

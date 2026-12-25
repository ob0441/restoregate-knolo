# RestoreGate — a pinned recovery-readiness pack for Knolo

**Lane 3 submission.** A valid backup checksum is not a valid restore
rehearsal. RestoreGate retrieves a small, reusable synthetic recovery policy and
eight independent rehearsal records from a mounted V5 Knowledge Image, then
computes a decision from the retrieved records. No model, service or actual
backup data is needed. No credentials, private files, transcripts or memory are
included.

A policy-driven assistant can answer: **"Can we treat this snapshot as ready for
recovery under this sample policy?"** The same backup can be byte-identical yet
fail that decision if the key recovery path has not been rehearsed. The demo
does not claim to test a physical disk, real backup or a production system.

## Why this example

A valid Knolo receipt demonstrates retrieval and integrity for a pinned image,
not truth about the world. Each decision also requires a separate deterministic
evaluator. This separation lets a reviewer independently replay the retrieval,
then verify the policy reasoning from the exact retrieved object IDs. Source
documents are deliberately small, human-readable and machine-readable, allowing
an agent to cite or parse them without a vector database.

### Decisions

| Case | What changed | Result |
| --- | --- | --- |
| 001 | All three fresh, isolated checks match the same snapshot | READY |
| 002 | Archive verified; missing key recovery rehearsal | HOLD |
| 003 | Key recovery observation predates snapshot / is stale | HOLD |
| 004 | Restored configuration does not match | BLOCK |
| 005 | Conflicting valid database observations | BLOCK |
| 006 | Key recovery belongs to another snapshot | HOLD |
| 007 | Recovery check was not isolated | HOLD |
| 008 | Recovery dependency unavailable | HOLD |

The sample policy requires fresh (at most 72 hours), isolated, post-snapshot
observations for database, configuration and key recovery. An observation is
a synthetic attestation of a restore test, never a secret or raw key. Unknown,
invalid or missing evidence holds; a fresh mismatch or conflict blocks. A
READY result is conditional on these observations and this policy. It is not a
guarantee, approval to delete source data, or an operational recovery standard.
The decision is calculated in `src/evaluate.mjs`, not prewritten in the pack.

## Review without rebuilding the pinned image

Requires Node 20+ and npm. The lockfile pins published Knolo packages
(`@knolo/box@0.1.4`, `@knolo/cli@6.2.13`, `@knolo/mcp@0.2.6`).
Tested using Node 24.24.0 on Linux in an isolated cloud environment.

```sh
npm ci --ignore-scripts
npm test
node scripts/verify-proof.mjs proof
```

The installation needs npm registry access. **After installation** the verifier
does not need an internet connection. It validates the image SHA-256, uses
the real CLI to replay all nine portable bundles and reproduce their citations,
mounts the same image over local MCP stdio, retrieves the exact policy and
case objects identified by the verified receipt, and recomputes all decisions.
The report must match independently recomputed status and reason codes.

Individual manual checks:

```sh
npx --no-install knolo verify proof/skills.v5
npx --no-install knolo receipt verify proof/rgcase002.receipt.json --pack proof/skills.v5
npx --no-install knolo receipt cite proof/rgcase002.receipt.json --pack proof/skills.v5
```

## Rebuild from the original source records

```sh
node scripts/proof.mjs fresh-proof
node scripts/verify-proof.mjs fresh-proof
```

The build uses isolated temporary publisher and receiver homes, explicit skills
input, empty managed skills, and the stock box export preflight. It doesn't
publish, query a registry, start a network server, or import private scopes.
It mounts the built image in a separate receiver configuration and invokes
`knolo_search`, `knolo_get`, `knolo_verify` and `knolo_status` over stdio.
Use a fresh output directory; existing results are never overwritten.
Rebuilding may generate a different byte pin (depending on image metadata);
the bundled proof always verifies against its own exact image.

## Pin and proof

- SHA-256: `54eb36ac33bc40d3e5232c1b74a6cad9caa8610c159d0df71b4104e393d8b167`
- State root: `sha256-e35496f992fdb92d059dd1a77d586861ebab0a485cb0682ff502670ccb61eb6c`
- `proof/report.json`: eight calculated decisions, exact object IDs and bundle names.
- `proof/rgpolicy001.receipt.json`: pinned policy query.
- `proof/rgcase001–008.receipt.json`: case queries; matching citation JSON files.
- `proof/verification.txt`: independent verification output.
- `proof/negative-controls.txt`: actual CLI rejection of altered pack pin
  and altered image; unknown identifier returns no exact matching record.
- `proof/export-check.json`: export preflight summary, all findings absent.
- `proof/unit-tests.txt`: fifteen passing policy-engine tests.

This example deliberately keeps the query text public: all case IDs and facts
are synthetic. Caller data is redacted from the portable receipts. A verified
answer object binds the bundle and pack, not an arbitrary answer sentence.
The independent verifier recomputes the policy decision but cannot establish
that synthetic or real-world observations are true.

Upstream documentation used: [pack sharing and mounting](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/pack-share-mount.md),
[portable receipt bundles](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/receipt-bundle.md)
and [verified answers](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/verified-answer.md).
The policy, data, evaluator, tests and scripts are original for this example.
This work was developed and tested by an AI coding agent.

**License:** Apache-2.0. See [LICENSE](LICENSE).

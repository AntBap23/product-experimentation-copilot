# Workflow operations: audit and implementation plan

## Existing foundations

The existing React/Vinext analytics application uses canonical read-only tools in
`platform/core.mjs`, bounded OpenAI Responses investigations, Supabase RPC and
PostHog queries, explicit experiment windows and allocation checks, and an
editable readout/PowerPoint exporter. The public deployment has its own atomic
SQLite Durable Object quotas. Commerce writes and private Sites authentication
are separate. Workflow orchestration, persisted reports, approvals, revision
history, evaluations and business benchmarks are new capabilities.

## Incremental delivery

1. Audit and specify the state and access model (this document).
2. Implement durable execution and one complete Experiment Readout path; test
   input, persistence, retries, cancellation, interrupted work and report identity.
3. Add versioned review, edits, approval/rejection and approved exports.
4. Extend the same engine with funnel and quality templates, retaining tools.
5. Add deterministic evaluation cases, measured operations and optional benchmarks.
6. Verify UI types, existing regression tests, builds and deployment dry runs.
   No production deployment or database initialization is part of this change.

## State and access model

Draft → Queued → Running → Awaiting Review → Approved / Rejected.
Queued/Running may be Cancelled or Failed. A retry resumes only a failed,
retryable read step, retaining execution and report IDs and completed evidence.
Every attempt is bounded and checkpointed. Review edits use optimistic revision
checks; approved reports are immutable. Rejected reports may be revised and
resubmitted for review. Execution time excludes waiting for human review.

A SQLite-backed WorkflowOperations Durable Object is scoped to a trusted private
Sites identity. Explicit `WORKFLOW_OWNER_IDS` authorization is required for every
workflow route, including reads. The public Worker has no workflow binding or
route. Source credentials and existing public quotas remain unchanged. The
storefront receives no workflow functionality. DO alarms execute one step at a
time and checkpoint before external work. Only read-only analytics calls retry.
Interrupted model work fails visibly rather than automatically repeating paid
calls. Persistent storage holds bounded aggregate evidence, report fields and
operational events, never unrestricted model conversations or provider secrets.

```mermaid
flowchart LR
  A[Private analytics Workflows UI] --> B[Trusted identity + owner allowlist]
  B --> C[Owner-scoped WorkflowOperations DO]
  C --> D[Alarm / checkpoint / retry budget]
  D --> E[Existing read-only analytics tools]
  E --> S[Supabase]
  E --> P[PostHog]
  D --> M[Existing bounded Responses analyst]
  M --> R[Evidence-pinned readout draft]
  R --> H[Human edits + approval history]
  H --> X[Existing PowerPoint + evidence export]
  C --> O[Measured operations + deterministic evals]
```

Cloudflare documents alarms as at-least-once delivery; execution therefore uses
persistent step checkpoints and attempt fencing, not assumptions of exactly-once
alarms. See [alarms](https://developers.cloudflare.com/durable-objects/api/alarms/)
and [SQLite storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/).
An external orchestrator could later call the authorized workflow API with stable
idempotency keys and poll execution state; it must not bypass approval or obtain
arbitrary SQL/data-write tools. No additional infrastructure service is needed.

## Implemented capabilities

| Capability | Reused | Added |
| --- | --- | --- |
| Experiment evidence | Existing Supabase/PostHog tools, allocation, effect and interval logic | Fixed workflow steps and pinned source snapshots |
| Interpretation | Existing bounded Responses loop with strict read tools | Optional interpretation from cached evidence, no extra source queries |
| Reports | Existing readout factory, metric snapshots and editable PowerPoint | Persisted narrative, optimistic revisions, human approval and approved export metadata |
| Funnel | Existing session-reach tool and canonical source comparison | Device-level facts, explicit hypotheses and reviewable report |
| Quality | Existing canonical comparison and latest-500 order-ID check | Exception findings, evidence references and root-cause caveats |
| Operations | Existing SQLite-backed DO pattern | Owner-scoped state, alarms, step leases, history and measured dashboard |
| Evaluation | Existing deterministic analytics/security tests | 34 contract cases, a labeled adversarial output corpus, structured claim grader |

## API and authorization

The existing private analytics catch-all routes `/api/workflows` to a separate
server-side workflow boundary. It requires trusted Sites authentication **and**
exact membership in the comma-separated `WORKFLOW_OWNER_IDS` server variable.
There is no fallback identity or browser token. Each owner hashes to a distinct
DO instance. Other owners cannot read an execution by guessing its UUID. Review
history stores the hashed actor identity, not email or the raw identity header.
These records are operational audit data, not an anonymous analytics feed.

| Endpoint | Behavior |
| --- | --- |
| `GET /api/workflows` | Owner's execution summaries, measured metrics and current deterministic evaluation run |
| `POST /api/workflows` | Create a validated draft with an idempotency key; optionally repeat a known workflow ID |
| `GET /api/workflows/:execution` | Pinned evidence, draft, steps, assessment, history and optional benchmark |
| `POST /api/workflows/:execution` | Revision-checked queue, cancel, bounded safe retry, save, approve, reject or benchmark |
| `GET /api/workflows/:execution/export` | Approved report plus evidence and audit data; rejects unapproved exports |

All workflow reads are private/no-store. Requests are same-origin, JSON writes
are streamed with a 64 KB limit, and unsupported fields/actions are rejected.
The public standalone Worker allowlist rejects every workflow endpoint before
it reaches this boundary. The public bundle's UI explains the private access
requirement; no owner state is exposed there. The storefront has no workflow
routes or binding.

## Reliability and limits

- At most 10 new executions per owner per UTC day, two active at once, and 200
  retained executions. Quota checks and idempotent creation are transactional.
- Each read has up to three automatic attempts with backoff; the analyst may
  explicitly retry twice more, for a lifetime maximum of five attempts per step.
  Repeated clicks are revision-checked and cannot reset attempt counters.
- A six-minute lease fences each attempt. Interrupted safe reads resume within
  budget. Interrupted model requests become visible failures and cannot be
  resumed by the read-retry action. An intentional new execution consumes a new
  daily allowance and has a distinct report ID.
- Cancelled work cannot publish late results. Completed steps are reused on
  recovery. The execution ID is also the report ID, preventing duplicate drafts
  from repeated alarm delivery.
- Aggregate evidence and report history have a bounded UTF-8 byte budget below
  the DO KV value limit. Oversized evidence fails with a useful narrowing action.
  Revision writes fail atomically when history is full.
- No network calls occur inside storage transactions. The alarm processes one
  step, checkpoints, and schedules remaining work. Persisted alarms recover work
  independently of browser polling. No production mutation or rollout tool is
  available to the agent.

## Evaluation methodology

Run `npm run eval:workflows`. This runs 34 deterministic checks without paid
model requests and writes the actual timestamped result to the ignored
`outputs/workflow-evaluations.json`. The private dashboard executes the same
checks when refreshed; it does not load a hardcoded success percentage.

Cases cover metric denominators, cents/USD, visitor/session definitions, funnel
reach, numerical scale errors, nonexistent metrics, missing/unknown sources,
causality, recommendations, missing samples, source conflicts, allocation,
uncertainty, invalid requests, scope injection and write-tool exclusion.

The labeled five-output corpus deliberately includes a wrong count, missing
attribution and a causal overclaim. Its numerical errors, unsupported-claim rate
and evidence coverage describe **synthetic outputs**, not production quality.
Grader accuracy measures whether accepted/rejected outputs match their labels.
The contract pass rate is reported separately. Neither score estimates real
model accuracy. Structured workflow claims are checked against exact evidence
paths and scored separately from this synthetic corpus.

`gradeClaims` accepts saved redacted claims and evidence for optional model-output
evaluation. Model prose is unstructured and remains human-verified. The phrase
checks are deliberately limited heuristics, not a comprehensive hallucination,
prompt-injection or causal-inference detector. A production model evaluation
would need sampled live responses, independently labeled numerical/claim
judgments, and adversarial paraphrases. No such model evaluation was run here.

## Review and business measurements

Execution summaries distinguish facts, hypotheses, limitations and recommended
investigation steps. Facts expose evidence IDs and numeric JSON paths. Every
query result includes source, dataset, UTC window, check time and exact query.
The model narrative is marked unverified, while approved human decisions have
an immutable narrative revision and actor/time metadata. Rejection requires a
reason; saving a revised rejected draft resubmits it for review. Reviews use
optimistic concurrency to prevent one open tab overwriting another's decision.

The optional browser timer records visible review/editing time only after the
analyst starts it; it pauses when the tab is hidden. Saving a revision records
that duration. The baseline is an owner-entered **measured** manual duration,
not an estimated industry benchmark. Assisted effort = execution + saved review
milliseconds. Time saved = baseline − assisted effort; reduction = saved /
baseline. Negative savings remain negative. Elapsed time from draft creation to
the latest review is separate and includes waiting. Savings stay provisional
until approval. Rework counts rejected review cycles; rework rate is the share
of ever-reviewed executions that have been rejected at least once. Approval and
rejection rates use current terminal review decisions.

No baseline, time saved or customer impact is seeded into the dashboard. No
model cost estimate is fabricated: the reused agent contract does not expose a
complete token ledger or a pricing configuration, so usage/cost are unavailable.
The dashboard's live numerical/attribution metrics cover structured claims only.

## Deployment and operation

1. Install locked dependencies as in the root README. Run `npm run sync:platform`
   to synchronize canonical code without reading or changing secrets.
2. Configure `WORKFLOW_OWNER_IDS` on the **private analytics** deployment, using
   exact trusted Sites user IDs. Leave it unset on public and storefront targets.
   The existing local-only Sites mock identity is `local_seedy`; allowlisting it
   is appropriate only in a local development `.dev.vars` file. No allowlist is
   enabled by default.
3. The private analytics config adds `WORKFLOW_OPERATIONS` bound to the
   `WorkflowOperations` class and the additive `workflow-v1` SQLite migration.
   Preserve existing hosted migration history. Existing source credentials stay
   server-side and do not need replacement.
4. Verify `npm test`, `npm run eval:workflows`, `npm run test:workflow-runtime`,
   TypeScript checks and both existing app builds. The runtime test uses real
   local SQLite DO storage/alarms with explicitly synthetic source responses.
   Its identity adapter exists only in `tests/runtime/worker.mjs` and is never a
   deployable entry point.
5. Build the public target and run `check:resume` to verify its unchanged public
   namespace/quotas. Public builds must never contain the workflow binding.
6. Deployment still requires explicit owner approval. No migration was applied
   to a hosted database, secret changed, or production deployment performed.

## Known limits

Single-owner workspaces are intentionally small and capped, with no bulk delete,
archival, shared team review, scheduled recurring runs or multi-tenant RBAC yet.
Exports let owners retain reports, but do not free retention capacity. A later
archival policy must explicitly preserve required audit records. Source checks
are required steps; a failed required source produces a recoverable failure,
rather than an apparently complete partial report. The quality audit is bounded
to aggregate parity plus latest-500 identifiers and cannot prove general delivery
latency or root cause. The funnel is session reach, not a sequential path model.
Only the included quick-add experiment is supported. Statistical methods and
guardrails are the existing implementation, including its sparse-sample limits.
AI prose requires human judgment, review time depends on analyst timer use, and
no real-customer business lift or production model quality has been established.

## Recorded verification

On December 8, 2026 (America/Chicago), the opt-in source integration check
executed the real WorkflowOperations class locally against existing Supabase
and PostHog read-only experiment tools for 2026-10-27 to 2026-11-24 UTC.
It reached Awaiting Review in 5,558 ms; all five steps completed on their first
attempt. Eight structured claims had matching evidence paths, zero detected
numerical errors and full evidence-reference coverage. This was one guided run
with no model calls and no source writes, not a productivity benchmark or model
quality estimate. The sanitized result is written to the ignored
`outputs/workflow-source-verification.json`.

To repeat deliberately, run
`node scripts/verify_workflow_sources.mjs --env-file /path/to/existing/server.env`.
The script loads only Supabase/PostHog settings into an ephemeral local Worker,
never loads a model key, and prints only operational metadata. It is excluded
from CI. The real SQLite/alarms regression separately verified approval and
restart persistence using explicitly synthetic source responses.

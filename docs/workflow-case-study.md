# Fieldwork: from analytics answers to governed work

An analytics answer is useful only if an organization can repeat it, check its
evidence, assign responsibility and know whether it saves effort. Fieldwork
already answered product questions with read-only PostHog and Supabase tools.
The operational gap was what happened next: drafts lived in a browser, execution
had no durable history, and an AI narrative had no recorded approval boundary.

The product decision was to make the **workflow** the unit of work. Analysts
choose an included experiment readout, checkout investigation or source-quality
check, set a cohort and date window, and inspect the same evidence-backed draft
through execution and human review. The interface extends the existing workspace
and reuses the experiment report generator. A recommendation cannot launch a
test, alter commerce records or invoke an external business action.

Reliability required more than a loading indicator. A lightweight owner-scoped
Cloudflare Durable Object stores execution IDs, step attempts, pinned evidence
and revision history. Alarms continue work after the browser closes. Stable
idempotency keys prevent duplicate creation; leases and cancellation fences
prevent interrupted attempts from publishing stale results. Read operations
retry within a fixed budget. Ambiguous paid-model interruptions fail visibly
instead of silently repeating calls. This keeps the design within the existing
Cloudflare architecture and avoids an unnecessary orchestration service.

Governance has a concrete product boundary. Workflow writes and reads require
trusted private identity plus an explicit owner allowlist. Anonymous analytics
retains its existing limits and read-only API. A reviewer can inspect every
structured assertion, edit the narrative, reject with a reason, or approve a
locked report. Approved experiment exports reuse native editable PowerPoint
objects; supporting JSON retains query evidence and history.

Evaluation began with deterministic contracts and adversarial synthetic outputs,
so contributors can run it without paid calls. The dashboard separates contract
pass rate, synthetic grader results and checks on actual structured workflow
findings. It does not describe those scores as live model accuracy. Unstructured
model prose still requires human judgment; this is a deliberate limit of a
small, auditable framework rather than a claim of solved hallucination detection.

Business value is measurable but not assumed. An owner may record a measured
manual baseline and visible human review time. The product compares those with
execution time, reports negative savings when appropriate, and distinguishes
working effort from elapsed waiting time. No customer lift, productivity
improvement or cost reduction is claimed without recorded measurements.

The tradeoffs are explicit: small owner workspaces rather than general team
RBAC; bounded templates rather than arbitrary SQL; recoverable failures rather
than silently substituted data; and human approval rather than automatic rollout.
These decisions prioritize trustworthy operation and make later expansion into
shared reviews, archival and optional external orchestration possible without
changing the underlying metric definitions.

See [architecture and operating guide](workflow-architecture.md) for the state
model, access boundaries, evaluation methodology, limits and verification commands.

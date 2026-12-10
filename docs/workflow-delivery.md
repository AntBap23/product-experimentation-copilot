# Workflow platform delivery

## Phase 1 — audit and design

Audited the existing architecture, README, operating guides, tests, private and
public Worker entry points, quota storage, metric tools, source queries and report
contracts. The implementation plan and state model are in
[workflow architecture](workflow-architecture.md). Existing analytics, experiment
calculations, quotas, storefront boundaries and report generation are reused.

## Phase 2 — durable experiment workflow

Added owner-scoped SQLite Durable Object execution with validated scopes,
idempotency keys, step checkpoints, timestamps, bounded safe read retries,
cancellation fencing, interrupted-call handling and evidence-pinned readouts.
The initial gate passed all 45 then-current tests, including eight engine tests,
before proceeding to later phases. A real local DO test subsequently verified
alarms, restart persistence, approved exports and owner isolation. A guided
workflow queried live Supabase and PostHog evidence and reached human review in
5,558 ms with no model call or production write.

## Phase 3 — human review and audit

Added persisted narrative edits, revision conflict checks, required rejection
reasons, rework history, explicit approval and locked approved reports. Native
PowerPoint export uses the existing report generator and retains editable charts,
tables and embedded workbooks. Evidence JSON includes the execution history.
A synthetic export regression verified approved labels and native report objects.

## Phase 4 — supported investigations

Added funnel and data-quality templates using the existing approved tools.
Funnel findings describe session reach and label hypotheses. Quality findings
separate aggregate parity from the bounded latest-500 order-ID check. Both use
the same execution, review, history and evidence contracts; their execution tests
passed. These are fixed supported templates, not arbitrary query builders.

## Phase 5 — evaluations, operations and value

Added 34 deterministic contract cases and a labeled five-output synthetic grader
corpus. All contract cases and expected grader judgments passed without paid
model calls. The dashboard distinguishes those checks from actual workflow
metrics and structured claim assessments. It records review decisions, failure
classes, measured execution time and optional human review time/manual baselines.
No savings, live model accuracy or cost estimates are fabricated.

## Phase 6 — integration and verification

The root suite passed 53/53 tests. The real SQLite/alarm and native PowerPoint
checks passed 2/2. Both private and public analytics builds passed. The freshly
built standalone public deployment dry run passed and listed only PUBLIC_DEMO_USAGE
as its Durable Object binding. Actual local routing returned 403 anonymously and
200 with zero executions plus 34 evaluation results for the allowed mock analyst.

Both full TypeScript checks passed. The storefront build passed in the working
copy and directly in the original repository. The final regression suite and
evaluations also passed in the original repository. A source/bundle scan found
no configured server secret values. All source changes were applied to the
existing repository with original-file hash checks and verified after copying.
Visual browser inspection could not complete because the browser control
connection timed out before loading the local page. This is a validation limit,
not evidence that a visual check passed. No production deployment was performed.

## Remaining limits

Workflow management requires an explicitly configured private owner allowlist.
Workspaces are limited to 200 retained executions and do not yet archive records
or support shared team approvals. Source checks are bounded and cannot establish
unverified root causes. Model prose requires human judgment; no paid live-model
quality evaluation was run. Review savings require actual timer/baseline records.
See the operating guide for quotas, security boundaries and deployment setup.

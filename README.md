# Fieldwork — AI Analytics & Workflow Operations

**[Open the live analytics site](https://fieldwork-analytics-demo.antbap23.workers.dev/)** · **[Architecture](docs/workflow-architecture.md)** · **[Technical case study](docs/workflow-case-study.md)**

Fieldwork turns product questions into repeatable investigations with inspectable evidence and a recorded human decision. It combines a demo storefront, product analytics, a bounded AI analyst, experiment reporting, and durable workflow execution in one application architecture.

The business problem is the work between an analytics question and a decision: gathering the right data, checking definitions, reconciling sources, preparing a report, and documenting review. Fieldwork makes those steps explicit so the work can be repeated, evaluated, and measured.

> **Public versus private:** The live site provides read-only analytics, Ask AI, experiment analysis, and draft report exports. Workflow execution, persisted reviews, approvals, and operations metrics require an explicitly authorized private deployment. The public Workflows section explains this access boundary; anonymous visitors cannot manage workflows.

## Explore the product

| Workspace | What it does | Access |
| --- | --- | --- |
| **Overview** | Shows website activity, shopper accounts, orders, USD revenue, checkout step reach, and product sales with source labels | Public analytics |
| **Ask AI** | Investigates supported questions using approved PostHog and Supabase tools, then returns an interpretation and query evidence | Public, quota-limited |
| **Experiments** | Compares control and variant outcomes, allocation, guardrails, exploratory segments, and available uncertainty estimates | Public analytics |
| **Experiment readout** | Pins the selected result, supports narrative edits, and exports editable PowerPoint and evidence JSON | Public browser drafts |
| **Workflows** | Creates repeatable investigations with durable steps, evidence snapshots, review history, approval, and approved exports | Private implementation; authorized deployment required |
| **Data Sources / Dictionary** | Explains source roles, compares matching records, and documents metric definitions and caveats | Public analytics |

A useful starting path is **Overview → Ask AI → inspect evidence → Experiments → Create readout**.

Example questions:

- Which products receive attention but few purchases?
- Where are shoppers dropping out of checkout?
- Do saved orders agree with confirmed PostHog purchases?
- How does quick add on product cards compare with the control experience?

The agent chooses from bounded tools. SQL and application code calculate the measures. Answers expose the source, dataset, UTC dates, returned results, exact query, and check time.

## Repeatable analytics workflows

Three templates extend the existing analytical tools and report system:

| Template | Evidence and validation | Reviewable output |
| --- | --- | --- |
| **Experiment Readout** | Retrieves the included experiment from Supabase and PostHog; checks allocation, source agreement, available statistical evidence, and guardrail limitations | Evidence-pinned readout with editable interpretation, recommendations, and an explicit human decision |
| **Funnel Performance Investigation** | Retrieves checkout session reach, commerce context, and canonical source comparison for Website activity | Observed facts, labeled hypotheses, limitations, and suggested investigation steps |
| **Data Quality Investigation** | Compares shared canonical counts and performs a bounded order-ID reconciliation | Exceptions, missing-record signals, possible explanations, and follow-up checks |

Analysts can select supported cohorts and dates, run an investigation, inspect each step and its evidence, edit the draft, reject it with a reason, or approve a locked report. Rejected drafts can be revised and resubmitted. AI interpretation is optional and uses the existing bounded Responses API analyst with pinned evidence.

The execution model is explicit:

```text
Draft → Queued → Running → Awaiting Review → Approved / Rejected
                    └──→ Failed / Cancelled
```

The engine records workflow and execution IDs, step attempts and statuses, timestamps, classified errors, evidence references, revisions, and review decisions. Stable creation keys prevent duplicate executions. The execution ID also identifies its report.

Reliability controls include:

- Durable step checkpoints and alarms that continue work independently of browser polling.
- Leases and cancellation checks that prevent late attempts from publishing stale results.
- Up to three automatic read attempts, with two additional explicit retries allowed within the five-attempt lifetime limit.
- Visible failure for interrupted model calls, with no automatic repeat of ambiguous paid work.
- Revision checks that prevent stale tabs from overwriting another review decision.
- Bounded evidence size and retention, with explicit failures when limits are reached.

Approved experiment reports reuse the native editable PowerPoint generator. Funnel and quality investigations export approved HTML reports. Evidence JSON preserves the report, source snapshots, and execution history.

See the [workflow operating guide](docs/workflow-architecture.md) for the full state model, API, recovery behavior, and limits.

## Architecture

Fieldwork extends the existing React, TypeScript, Vinext, and Cloudflare Workers application. It uses the existing Cloudflare storage pattern rather than adding a separate orchestration service.

```mermaid
flowchart LR
  Store[Demo storefront] --> DB[(Supabase)]
  Store --> PH[PostHog]
  DB -->|Durable event outbox| PH
  Public[Public analytics UI] --> API[Read-only analytics API]
  API --> Tools[Approved analytical tools]
  API --> Agent[Bounded Responses analyst]
  Agent --> Tools
  Private[Private Workflows UI] --> Auth[Trusted identity and owner allowlist]
  Auth --> Ops[SQLite Durable Object and alarms]
  Ops --> Tools
  Ops -->|Optional interpretation| Agent
  Tools --> DB
  Tools --> PH
  Ops --> Review[Human review and revision history]
  Review --> Export[Approved report and evidence]
```

| Component | Responsibility |
| --- | --- |
| **PostHog** | Browser profiles and sessions, pageviews, product interest, and confirmed canonical events |
| **Supabase** | Application sessions, carts, saved orders, purchase-time order lines, experiment assignments, and canonical records |
| **OpenAI Responses API** | Optional interpretation through strict, bounded read-only tools |
| **Public quota Durable Object** | Atomic operational counters for the anonymous analytics site |
| **Private workflow Durable Object** | Owner-scoped execution state, pinned evidence, step checkpoints, and review history |
| **Existing report modules** | Readout construction, editable PowerPoint generation, and evidence exports |

The storefront, public analytics Worker, and private analytics target retain separate access boundaries. A future external orchestrator could integrate through an authorized workflow API; none is required for the current implementation.

## Measurement contracts

The product keeps similar-looking measures distinct:

- **Visitors and shoppers:** PostHog browser profiles differ from signed-in Supabase shopper accounts.
- **Sessions:** Native browser sessions and application shopping sessions have different boundaries.
- **Checkout funnel:** Counts measure sessions reaching each step; they do not establish a strictly ordered path.
- **Product interest:** Viewer and cart-user counts are behavioral proxies, with independent denominators.
- **Revenue:** Gross merchandise revenue in USD uses quantity × purchase-time unit price. Refunds, tax, and shipping are excluded.
- **Experiment conversion:** Outcomes use the experiment unit's first exposure and subsequent attributed activity. Sparse samples can suppress the illustrative interval; segments remain exploratory.
- **Source comparison:** Shared canonical counts exclude browser-only traffic. Database `purchase` maps to PostHog `order_completed`. The separate identifier audit covers the latest 500 orders per source.

Windows are UTC, start-inclusive and end-exclusive, with a maximum span of 93 days. Commerce and experiment controls have separate scopes; the synthetic experiment fixture has a fixed analysis horizon.

Definitions and calculation details are documented in the [analytics workspace guide](docs/analytics-workspace.md), [revenue contract](docs/product-revenue.md), and [collection guide](docs/website-collection.md).

## Evaluation and observability

The evaluation framework runs **34 deterministic contract cases without paid model calls**. It covers KPI definitions, numerical interpretation, source attribution, missing and conflicting evidence, allocation, statistical uncertainty, unsupported recommendations, hallucinated metrics, invalid requests, and prompt injection boundaries.

A labeled synthetic response corpus includes deliberately incorrect outputs to check the grader. Contract pass rates, synthetic grader results, and assessments of actual structured workflow claims are reported separately. Numeric assertions are checked against paths in pinned evidence. Unstructured model prose requires human verification; the heuristic grader has limited coverage.

The private operations dashboard reports actual retained executions, completion and failure counts, durations, review status, approval and rejection rates, common errors, structured evidence coverage, and current deterministic evaluation results. Usage and cost remain unavailable where the existing agent contract lacks a complete usage ledger and pricing configuration.

### Optional value benchmark

An owner can record a measured manual reporting baseline and use the visible review timer to record human review and editing time.

```text
Assisted effort = workflow execution time + recorded human review time
Time saved      = measured manual baseline − assisted effort
Reduction (%)   = time saved / manual baseline × 100
```

Elapsed time, including waiting, is reported separately. Negative savings remain visible, and results are provisional until approval. No productivity gain, customer lift, or cost reduction is claimed without supporting measurements.

## Security and operating limits

Analytics access stays read-only. The model cannot execute arbitrary SQL, alter production records, launch experiments, or ship a variant. Source credentials stay on the server.

| Boundary | Current controls |
| --- | --- |
| **Public AI** | Three investigations per browser per UTC day and 20 globally per UTC day, plus request limits |
| **Private workflow access** | Trusted private identity plus exact membership in server-side `WORKFLOW_OWNER_IDS`; unset configuration denies access |
| **Private workflow capacity** | Ten new executions per owner per UTC day, two active at once, and 200 retained executions |
| **Review** | Required human approval, immutable approved narratives, revision checks, and rejection reasons |
| **Logging and evidence** | Bounded aggregate evidence and audit events; no unrestricted raw model conversations or credential values |

AI quotas count attempts; an investigation can use several model requests. Provider usage is billed separately.

Public routes reject workflow management, commerce writes, telemetry retries, unsupported cohorts, arbitrary tool arguments, cross-origin requests, and spoofed private identity headers. Workflow approval does not trigger an external business action.

## Data scope and current limits

Website activity includes captured manual and automated demo journeys. Shopper identities are fictional, payments are simulated, and generated cohorts are labeled. Counts describe those records and do not establish real-customer demand or treatment lift.

The included experiment compares product-detail-first cards with direct **Add to bag** cards. The interface does not create arbitrary experiments. Source-quality checks are bounded and cannot establish an unverified root cause or general delivery latency. Shared team approvals, archival, and scheduled recurring workflows are not implemented. Review time depends on analyst timer use. There is no current published demo video.

## Run locally

Use Node **22.13 or newer** and the committed lockfiles:

```sh
npm ci
npm --prefix sites/fieldwork-agent ci
npm --prefix sites/fieldwork-supply ci
```

Create an ignored `.env` from `.env.example` only if no existing configuration is present. Preserve existing secrets and database contents.

| Server configuration | Purpose |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Approved database queries |
| `POSTHOG_PROJECT_ID`, `POSTHOG_PERSONAL_API_KEY`, optional `POSTHOG_APP_HOST` | PostHog query access |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | Optional model-driven analysis using a model available to the project |
| `POSTHOG_HOST`, `POSTHOG_PROJECT_TOKEN`, `SESSION_SECRET` | Storefront capture and signed sessions; the session secret must contain at least 32 random characters |
| `WORKFLOW_OWNER_IDS` | Explicit allowlist for private workflow operations; leave unset on the public and storefront targets |

A fresh development database needs the schema and applicable versioned migrations. Follow the [setup guide](docs/platform_build.md); do not reinitialize a populated project.

```sh
npm run configure
# Start in separate terminals:
npm run dev:analytics   # http://localhost:3000
npm run dev:store       # http://localhost:3001
```

`configure` writes ignored runtime configuration and synchronizes shared code. Use `npm run sync:platform` to synchronize modules without reading credentials. Edit canonical modules in `platform/`, not their generated app copies. Private workflow use also requires the workflow binding and an allowed trusted identity; see the [operating guide](docs/workflow-architecture.md#deployment-and-operation).

## Verify and deploy

```sh
npm test
npm run eval:workflows
npm run test:workflow-runtime
```

CI also runs both apps' TypeScript checks, private/public analytics builds, the storefront build, and the standalone deployment dry run. It retains a short-lived public build package with a commit marker for verified manual deployment. CI does not receive Cloudflare deployment credentials or automatically publish production.

For the existing standalone public target:

```sh
npm --prefix sites/fieldwork-agent run build:resume
npm --prefix sites/fieldwork-agent run check:resume
npm --prefix sites/fieldwork-agent run deploy:resume
```

Build the public target immediately before checking or deploying it. The deployment script rejects a private-Sites artifact. Reconcile hosted variables before publishing; the latest public release used `--keep-vars` and retained existing secrets and quota storage. Ordinary app `build` commands retain the private Sites targets. See [deployment instructions](docs/resume-hosting.md).

### Recorded verification

| Check | Recorded result |
| --- | --- |
| Regression tests | **53/53 passed** |
| Deterministic evaluation cases | **34/34 passed** |
| SQLite/alarms and editable PowerPoint checks | **2/2 passed** |
| TypeScript and application builds | Passed for both apps, including private/public analytics targets |
| Public deployment | Deployed; updated page and analytics queries returned successfully |
| Public access boundaries | Workflow management and commerce write routes remained blocked |

The deployed site was checked with live analytics evidence and no source errors. An additional guided experiment workflow retrieved live Supabase and PostHog evidence and reached human review without model calls. The automated and synthetic results do not establish live model accuracy or measured business savings.

See the [phase-by-phase delivery report](docs/workflow-delivery.md) and [successful deployment-build CI run](https://github.com/AntBap23/product-experimentation-copilot/actions/runs/48472354510) for verification context. Current analytics values should be inspected in the app for the selected scope.

## Repository guide

| Path | Purpose |
| --- | --- |
| `sites/fieldwork-agent/` | Analytics UI, dictionary, readout exports, workflow review, and public/private Worker targets |
| `sites/fieldwork-supply/` | Separate demo storefront and application API |
| `platform/` | Canonical metric tools, bounded agent, workflow engine, evaluations, sessions, and event delivery |
| `database/`, `supabase/migrations/`, `sql/` | Schema, versioned database changes, and analytical query references |
| `tests/` | Calculation, access, execution, recovery, review, and export checks |
| `docs/` | Architecture, data contracts, operating instructions, delivery record, and technical case study |

Historical Python/Streamlit prototypes and recording scripts are retained as prior work; the React/Vinext applications are the current runtime.

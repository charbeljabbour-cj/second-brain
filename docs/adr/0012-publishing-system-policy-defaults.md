# Publishing System policy defaults

Status: Accepted

## Context

The Publishing System cannot be implemented safely until the first platform, account connection model, credential policy, approval expectations, export targets, scheduling behavior, and metrics expectations are explicit. Public posting is reputation-sensitive, so defaults must favor owner control and deployment-time secrets over convenience.

## Decision

Use LinkedIn as the first connected publishing platform.

The initial account model is a single owner-managed LinkedIn account. The application will represent account connection status, but it will not implement an OAuth account-connection UI in the first adapter slice. Credentials are provided through deployment-managed secrets or environment variables and read through typed configuration. Platform access tokens, refresh tokens, client secrets, and app secrets must not be stored in ordinary application tables, logs, analytics events, Content Memory, or publish snapshots.

Publishing Approval is required per platform-specific publish snapshot. Approval records the final text, media references, target platform, approver, approval timestamp, and source draft version. Editing a draft after approval does not mutate an approved snapshot. Cancellation creates audit history and prevents scheduling/posting from that snapshot unless the owner creates a fresh approval.

Article publishing is deferred as a connected platform. The first article output target is export-only Markdown or HTML from approved snapshots. Presentation export is also deferred as a connected platform; the first presentation target remains structured narrative or slide-by-slide outline export until a deck generation/export policy is approved.

Scheduling policy:

- Only approved publish snapshots can be scheduled.
- The owner can schedule, cancel, and reschedule before posting.
- Posting workflows must use idempotency keys derived from the snapshot and schedule/job identity to prevent duplicates.
- Retryable platform failures can be retried with bounded attempts and visible audit events.
- Auth failures, validation failures, and owner-cancelled jobs are terminal until owner action changes the state.

Metrics policy:

- LinkedIn metrics are the first automated metric-import target when platform support exists.
- Manual metric import remains valid for any platform or exported artifact.
- Metrics attach back to publish snapshots and then to Content Drafts, Content Ideas, Angles, Topics, Claims, Evidence, and Series where IDs are available.
- Metric import failures must be observable and retryable when caused by transient platform/API errors.

## Consequences

The next implementation slice can build the Publishing Approval boundary with a concrete first platform and hard posting gate. Platform adapters can model LinkedIn capabilities first while keeping the adapter interface open for X/Twitter, article publishing, and presentation export later.

Deferring OAuth UI and connected article/presentation targets reduces initial blast radius. Operators must provision platform credentials in Dokploy or the deployment secret store before live posting can work.

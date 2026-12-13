# Document processing and curation lifecycles are independent

Status: Accepted

## Context

The Documents view used one status field for two different questions: whether source processing had finished and whether AI-generated highlights needed review. Imported Readwise highlights do not need proposal generation, so successfully indexed documents could remain `queued`. Transient proposal rate limits could likewise label useful, processed sources as `error`. Because proposal failures were returned as successful workflow values, Inngest could not retry them.

## Decision

Documents persist two independent lifecycles:

- `processing_status` is `queued`, `processing`, `completed`, or `failed`, with attempts, timestamps, and a processing-specific error.
- The existing document `status` remains the curation lifecycle: `queued`, `proposing`, `awaiting_approval`, `committed`, `skipped`, or `error`.

Imported-highlight-only sources set curation to `skipped`, displayed as “not needed,” and continue through Knowledge Assembly. Knowledge Assembly owns the processing lifecycle and records failure before rethrowing so Inngest retries it. Proposal jobs throw retriable rate-limit errors and non-retriable validation errors instead of returning a successful `failed` payload.

A bounded scheduled reconciler re-enqueues stale `queued`, `processing`, and `failed` documents with fewer than five attempts. An authenticated operator endpoint can request an immediate bounded pass for backfills. Migration backfill marks documents with completed indexing, evidence, or a prior processed timestamp as completed and normalizes imported-highlight curation.

## Consequences

The Documents UI can accurately answer both “is this source usable?” and “does curation require attention?” A source may be processing-complete while curation is awaiting approval or not needed. Transient failures retry durably, stale work heals gradually, and repeated processing remains bounded and idempotent.

The extra lifecycle adds columns and repository methods, and operators must inspect `processing_error` separately from curation `last_error`. Documents that lack historical completion evidence remain queued and are repaired by the reconciler rather than being declared complete optimistically.

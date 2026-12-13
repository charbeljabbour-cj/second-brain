# Research Radar automated discovery policy

Status: Accepted

## Context

Research Radar already accepts manual and CSV trend intake, but staying current requires the owner to discover every signal elsewhere first. Automated discovery must cover the owner's chosen technology fields without weakening the grounding boundary in ADR 0008 or treating a single popular post as a trend. X and LinkedIn also expose different levels of public search access, so the system must be explicit about evidence quality and provenance.

## Decision

Research Radar supports three intake modes:

- Manual entry and CSV import remain available.
- The owner can launch an on-demand AI research run with a chosen domain, platform, lookback, language, region, account, keyword, exclusion, candidate-limit, and confidence scope.
- The owner can persist the same scope as a daily, weekly, or every-N-days schedule at a local wall-clock time and IANA timezone. Asia/Dubai is the initial UI default.

The initial automated research adapter uses OpenRouter web search with a model capable of current web research. It searches X, publicly indexed LinkedIn pages, and the open web according to the selected scope. It does not authenticate to, scrape private areas of, or claim complete coverage of LinkedIn. LinkedIn observations found through public web indexing are lower-confidence signals until a first-party data connector is approved.

Every AI candidate must include at least one URL citation returned by the research provider. The adapter discards uncited observations. Candidates record the model, run, search timestamp, confidence, momentum and relevance scores, why-trending explanation, observed platforms, and source observations. Engagement metrics are optional and must never be invented.

Qualified candidates are added automatically as `new` Research Radar items. A canonical domain-and-title key prevents repeat runs from creating duplicate items; new observations can still attach to an existing item. Run and schedule execution use stable idempotency keys, persist lifecycle status and counts, and surface partial or failed outcomes in the UI.

Automated intake does not bypass ADR 0008. A discovered item may influence content planning only after it maps to owned Topics, Claims, Evidence, or Open Questions. Otherwise it remains learning, research, topic-candidate, or Gap Queue work.

## Consequences

The owner can keep the radar fresh without losing manual control or evidence visibility. Scheduled research can add items silently, but it cannot silently produce public-ready content or publish externally.

Research quality depends on public indexing and the configured provider. First-party X or LinkedIn connectors can later implement the same research-client port without changing run, observation, deduplication, mapping, or scheduling semantics.

Operators must provide `OPENROUTER_API_KEY`. Provider authentication, availability, rate limits, malformed responses, and partial persistence are recorded as visible run failures rather than being hidden.

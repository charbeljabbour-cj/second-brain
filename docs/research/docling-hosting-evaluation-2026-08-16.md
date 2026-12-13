# Docling self-hosting evaluation for document ingestion

Date: 2026-08-16
Decision status: evaluation only; no production parser or deployment configuration changed
Evaluated releases: Docling `v2.120.1` (2026-08-14) and docling-serve `v1.30.0` (2026-08-07)

## Executive verdict

**Verdict: viable with specific additions, not a drop-in full replacement yet.**

Docling covers the essential parsing substrate that this system currently receives from Reducto: PDF, DOCX, PPTX and image inputs; OCR for scanned PDFs/images; layout and reading order; tables; figures; page/bounding-box provenance; lossless JSON; Markdown; native RAG chunks; and a self-hosted REST service with asynchronous jobs. Docling and docling-serve are MIT-licensed and can run locally or offline. The current releases are [Docling v2.120.1](https://github.com/docling-project/docling/releases/tag/v2.120.1) and [docling-serve v1.30.0](https://github.com/docling-project/docling-serve/releases/tag/v1.30.0).

It is **not** a transparent replacement for our existing client for four reasons:

1. Docling returns a `DoclingDocument`, not the Reducto-shaped `chunks[].blocks[]` response our worker consumes.
2. Our worker expects figures and tables to expose fetchable `image_url` values. Docling can create actual figure/table crops, but its REST exports use embedded or referenced image artifacts, so the adapter must persist those artifacts directly rather than pretend they are provider URLs.
3. Reducto's `summarize_figures` behavior must be replaced with Docling picture-description enrichment. That requires an additional local VLM artifact or an explicitly allowed external OpenAI-compatible endpoint; it is not part of base parsing.
4. Format support is not proof of equivalent quality. Complex reading order, merged tables, Office-embedded images, crop fidelity, and description grounding must pass a corpus benchmark before Docling becomes primary.

The safest path is therefore a **shadow deployment and bake-off**, followed by a provider-neutral parser adapter and gradual promotion. Do not remove Reducto until the acceptance gates below pass.

## What the current application actually requires

The existing parser port asks for:

- URL-based synchronous and asynchronous parsing;
- chunks with content plus typed blocks;
- block content, page number, image URL and optional confidence;
- chunk sizing/mode, figure summaries, Markdown/HTML tables, returned images and page ranges.

See [`packages/app/src/ports/document-parser.ts`](../../packages/app/src/ports/document-parser.ts) and the current Reducto response contract in [`packages/clients/src/reducto/schemas.ts`](../../packages/clients/src/reducto/schemas.ts).

The production document worker currently does more than extract text:

- asks for variable chunks at the project default of 400 tokens;
- asks for embedding-optimized text, figure summaries, Markdown tables, and figure/table images;
- maps table/figure blocks and their page/bbox into source assets;
- downloads the provider's image URL and durably stores the bytes;
- generates Voyage Multimodal and Cohere image embeddings;
- stores text chunks, document content and document-level metadata;
- uses the synchronous parser call in the active execution path even though an async interface exists.

See [`services/worker/src/inngest/functions/process-document.ts`](../../services/worker/src/inngest/functions/process-document.ts), especially the parse options, visual-asset loop and block mapper.

This means “replacement” must preserve both structured text retrieval and the visual-asset pipeline. A parser that returns only Markdown is insufficient.

## Capability matrix

| Required capability | Docling support | Fit for this system | Required addition or caveat |
|---|---|---|---|
| PDF | Yes | Strong baseline | Benchmark digital, scanned, multi-column and complex-layout PDFs. |
| DOCX | Yes | Partial-to-strong | Office documents use a declarative/simple backend rather than the PDF ML pipeline. OCR of text inside embedded Office images is not equivalent to scanned-PDF OCR. |
| PPTX | Yes | Partial-to-strong | Same Office caveat; verify slide reading order, grouped shapes, charts and embedded images. |
| Image inputs | PNG, JPEG, TIFF, BMP and WEBP | Strong baseline | Use the PDF/image standard pipeline with OCR enabled. |
| Scanned-document OCR | Yes; multiple OCR engines and full-page/region modes | Strong baseline | Select and pin one OCR preset and its language artifacts. Accuracy and speed are engine-specific. |
| Reading order | Ordered `body` tree plus document hierarchy | Strong design, unproven corpus parity | Bounding boxes are available “if available”; multi-column and pathological layouts need gold-label tests. |
| Headers/footers/body separation | `body` and `furniture` trees | Better than the minimum current contract | Adapter must map or deliberately discard furniture. |
| Tables | TableFormer `fast`/`accurate` structure extraction | Strong baseline | Use accurate mode for the bake-off. |
| Merged cells | Preserved in lossless JSON, HTML, DocTags and DocLang | Better than current Markdown-only table use | Markdown flattens row/column spans. Preserve Docling JSON or HTML alongside chunk text if merged-cell fidelity matters. |
| Figure detection | Yes; picture items and optional classification | Strong baseline | Figure recall and false-positive rate need measurement. |
| Actual figure/table crops | Yes for PDF through generated picture/table images; exports can embed or reference PNGs | Functionally sufficient with adapter work | REST artifacts are not Reducto `image_url`s. Unpack referenced artifacts or decode embedded images and write directly to `msb-assets`. Office crop parity is undocumented. |
| Existing captions | Represented on picture items | Strong baseline | Map captions into source-asset `caption` and embedding text. |
| Generated figure descriptions | Optional local or API-based picture-description enrichment | Partial | Prefetch a local picture-description model such as the official `smolvlm` preset, or explicitly choose a separate private VLM service. Base container models do not include this extra model. |
| Chart understanding | Optional chart extraction and picture description | Additional capability | Treat as experimental until numeric chart extraction is benchmarked. It should not be conflated with generic figure description. |
| Whole-document summary | No built-in replacement identified | Not required from the parser itself | Keep document summarization in the existing LLM pipeline. Picture descriptions are not document summaries. |
| Page and bbox provenance | `ProvenanceItem` carries `page_no`, `bbox`, coordinate origin and character span | Strong | Normalize Docling `l/t/r/b` coordinates and origin into the source-asset bbox convention. |
| Confidence | Document/page conversion confidence and component grades | Partial | Our block confidence is optional. Do not invent per-block confidence from a document/page score; store the richer report separately. Docling says table confidence is not yet implemented. |
| Markdown | Yes | Sufficient for display/text fallback | Not lossless for provenance or merged cells. |
| Lossless JSON | Yes | Preferred canonical adapter input | Persist parser provenance/version in metadata for audit and reprocessing. |
| RAG chunks | Hierarchical, hybrid and line-based chunkers; chunk JSONL | Strong baseline | Configure the hybrid chunker for the project's 400-token ceiling and verify headings, captions, page numbers and table-header repetition. |
| Async jobs | Submit, poll, WebSocket updates and fetch-result endpoints | Strong | Results are not permanent storage; the worker must fetch and persist them before TTL/removal. |
| TypeScript integration | REST/OpenAPI is language-neutral | Straightforward but custom | Implement a typed TypeScript client and Zod schemas. There is no need to run Python inside the Bun worker. |
| Local/offline processing | Yes | Strong privacy advantage | Prefetch every model and OCR artifact, mount them read-only, disable remote services/plugins and restrict egress. |

Primary sources: [supported formats](https://docling-project.github.io/docling/usage/supported_formats/), [DoclingDocument and reading order](https://docling-project.github.io/docling/concepts/docling_document/), [serialization and merged-cell behavior](https://docling-project.github.io/docling/concepts/serialization/), [OCR engines](https://docling-project.github.io/docling/concepts/OCR/), [figure and table crop export](https://docling-project.github.io/docling/_generated/examples/export_figures/), [picture descriptions](https://docling-project.github.io/docling/_generated/examples/pictures_description/), [chunking](https://docling-project.github.io/docling/concepts/chunking/), [confidence grades](https://docling-project.github.io/docling/concepts/confidence_scores/), and the [docling-serve v1 REST API](https://docling-project.github.io/docling/usage/api_server/rest_api/).

## Important functional gaps

### 1. Response-shape compatibility

Docling's richer model is an advantage, but our current port is Reducto-shaped. A new `DoclingClient` needs to:

1. submit a source or multipart file;
2. request lossless JSON plus chunks and image artifacts;
3. poll the async task and fetch the result;
4. validate the response;
5. traverse the ordered body tree;
6. map text/title/header/list/key-value/table/picture items to provider-neutral blocks;
7. preserve item references, provenance and parser version;
8. return or persist visual bytes without relying on public URLs.

This is integration work, not a model limitation. It also suggests deepening the parser port so it represents visual assets as bytes/storage objects rather than provider-specific URLs.

### 2. Visual asset transport

Docling's official PDF example proves it can render page images and crop `TableItem` and `PictureItem` objects. Its export modes are `placeholder`, `embedded` and `referenced`; referenced mode writes PNG sidecars. The service can return files/ZIP artifacts when outputs are not a single inline JSON object.

Our current worker, however, skips a visual block when `image_url` is absent and fetches that URL before storing it. For Docling, the correct design is to decode/unpack the returned crop and call the existing asset storage directly. Creating temporary HTTP URLs solely to imitate Reducto would add failure modes and weaken privacy.

### 3. Figure descriptions

Docling supports local picture-description models and OpenAI-compatible APIs. The current default picture-description preset is `smolvlm`, but the published base image preloads only the default layout, TableFormer, picture classifier, RapidOCR and EasyOCR artifacts. Extra description models must be prefetched into an image or mounted artifact volume; missing models fail at runtime rather than silently downloading in the standard managed-artifact path.

For a private deployment, start with the local `smolvlm` preset for the benchmark. Do not assume it equals Reducto's descriptions: compare grounding, chart-label transcription, omissions and hallucinations. If it is insufficient, evaluate a separately hosted Granite Vision service. Using OpenRouter would restore external data transfer and should be an explicit fallback, not the default self-hosted path.

Primary sources: [docling-serve model handling](https://github.com/docling-project/docling-serve/blob/v1.30.0/docs/models.md), [model catalog](https://docling-project.github.io/docling/usage/model_catalog/), and [picture-description example](https://docling-project.github.io/docling/_generated/examples/pictures_description/).

### 4. Office embedded images

The converter source assigns PDF/image inputs to the standard ML pipeline and Office formats to simpler declarative pipelines. Docling supports DOCX/PPTX, but the official material does not establish OCR or crop parity for text inside embedded Office images. This must be a distinct acceptance fixture, especially for presentation charts and document screenshots.

Primary source: [tagged converter source](https://github.com/docling-project/docling/blob/v2.120.1/docling/document_converter.py) and [tagged simple pipeline](https://github.com/docling-project/docling/blob/v2.120.1/docling/pipeline/simple_pipeline.py).

## Hosting feasibility

### Containers and versioning

Docling publishes CPU and CUDA docling-serve images for amd64/arm64 as applicable. At `v1.30.0`, documented image sizes are approximately 4.4 GB for the CPU variant, 8.7 GB for the general amd64 image and 11.4 GB for CUDA 12.8. CUDA images deliberately do not publish a floating `latest`; the project recommends explicit versions. The code in both Docling and docling-serve is MIT-licensed, but model artifacts have their own licenses.

For production:

- pin `ghcr.io/docling-project/docling-serve-cpu:v1.30.0` by immutable digest;
- build a thin, pinned derivative image or an immutable model-volume preparation job for the selected picture-description model;
- record every model repository, revision, checksum and license;
- do not rely on Hugging Face `main` revisions or runtime downloads;
- renovate/test upgrades deliberately rather than following `latest`.

Sources: [docling-serve container matrix and tagging policy](https://github.com/docling-project/docling-serve/tree/v1.30.0), [Docling MIT license](https://github.com/docling-project/docling/blob/v2.120.1/LICENSE), [docling-serve MIT license](https://github.com/docling-project/docling-serve/blob/v1.30.0/LICENSE), and the [Docling model repository](https://huggingface.co/docling-project/docling-models).

### CPU, RAM and GPU

Docling runs on CPU and GPU. Device selection, CPU threads, page batch size and enrichment batch size are configurable. The official deployment examples use roughly 4 GiB memory for one converter worker and up to 8 GiB for an API deployment, but these are examples rather than a supported sizing guarantee. Multiple local workers load separate models unless model sharing is enabled, so worker count can multiply RAM/VRAM use.

The official GPU guide reports pipeline benchmarks such as 3.1 pages/s for a standard no-OCR pipeline and 2.4 pages/s for GraniteDocling on an L40S test host. These are not service-level SLOs and do not predict OCR-heavy or image-description workloads. [Official GPU performance results](https://docling-project.github.io/docling/usage/gpu/#performance-results)

Recommended initial allocation for this workload:

- CPU-only service;
- 1 Docling task worker;
- 4 CPU threads;
- 6-8 GiB hard memory limit;
- conservative OCR/layout/table batch sizes;
- no GPU requirement for the initial four-PDF recovery and corpus bake-off.

These are starting limits, not certified requirements. Before deploying beside the existing stack, confirm the Dokploy host has at least 8 GiB **available headroom under load**, plus image/model disk capacity. If it does not, use a separate compute node. A local lightweight picture model is feasible on CPU, but a larger Granite Vision lane should be evaluated on a GPU node rather than sharing a constrained application host.

### Jobs, concurrency and scaling

docling-serve supports three engines:

- `local`: defaults to two task workers; state is local to the instance;
- `rq`: separates API, Redis and conversion workers and is the clearest documented horizontal-scaling topology;
- `ray`: offers more advanced actors/autoscaling, but is unnecessary for the initial corpus and operationally heavier.

Because this application already uses Inngest as its durable orchestration queue, start with one local Docling worker and one in-flight document per worker process. This avoids adding a second Redis-backed queue before load requires it. Use docling-serve's async endpoint so HTTP connection lifetime is not the job lifetime.

Move to RQ only when measured queue delay or throughput requires multiple Docling workers. At that point, use a dedicated Redis instance rather than sharing `msb-inngest-redis`; the workloads have different retention, memory and failure semantics. Official RQ defaults retain results for four hours, so the adapter must fetch and durably persist results promptly.

Sources: [v1.30.0 configuration](https://github.com/docling-project/docling-serve/blob/v1.30.0/docs/configuration.md), [deployment examples](https://github.com/docling-project/docling-serve/blob/v1.30.0/docs/deployment.md), and [RQ worker deployment](https://github.com/docling-project/docling-serve/blob/v1.30.0/docs/deploy-examples/docling-serve-rq-workers.yaml).

## Proposed Dokploy topology

### Phase 1: shadow service

```text
Inngest -> msb-worker -> private multipart upload -> msb-docling
                       <- async task/result ---------

msb-docling -> model cache (read-only)
msb-worker  -> msb-assets / PostgreSQL / Qdrant
```

Deploy `msb-docling` in the application compose, but place it on a new private internal network shared only with `msb-worker`; do not publish port 5001 through Caddy or Dokploy. The worker remains on both that private network and `msb-shared`. Docling does not need direct access to PostgreSQL, Qdrant, Neo4j or Inngest.

Recommended service controls:

| Control | Initial value |
|---|---|
| Image | CPU image pinned to `v1.30.0` and immutable digest |
| Engine | `local` |
| Task workers | `1` |
| Torch CPU threads | `4` |
| UI | disabled |
| API key | required through deployment secret |
| CORS | restrictive/empty; no browser clients |
| Remote services | disabled |
| External plugins | disabled |
| Custom VLM/config inputs | disabled; allow only admin-selected presets |
| Error details | sanitized |
| Management endpoints | disabled |
| Version endpoint | disabled after deployment verification |
| Health | liveness `/livez`; readiness `/readyz`, not `/health` alone |
| Metrics | Prometheus endpoint internal only; OTLP traces/metrics export disabled unless explicitly configured |
| Model loading | load at boot; readiness waits for model initialization |
| Model storage | immutable/persistent cache mounted read-only at runtime |
| Scratch | dedicated bounded volume; single-use results and cleanup enabled |
| Input | worker downloads/validates source, then sends multipart bytes |
| Egress | deny after model prefetch; no runtime Hugging Face or provider access |
| Limits | explicit maximum file size, page count, sources/request and document timeout based on measured corpus maxima |

docling-serve exposes `/health`, `/livez`, `/ready`, `/readyz`, `/version` and `/metrics`. Its readiness endpoint gates on model loading, queue-processor health and orchestrator connectivity, so it is the correct Dokploy health check. [Tagged health/readiness source](https://github.com/docling-project/docling-serve/blob/v1.30.0/docling_serve/app.py)

### Phase 2: scaled parsing, only if measured

```text
msb-worker -> docling API (RQ engine) -> dedicated docling Redis
                                          |-> docling worker 1
                                          |-> docling worker 2
```

Keep the API internal, mount the identical immutable model cache in each worker, and scale conversion workers independently. Results remain transient in Docling/RQ and canonical in our asset store/PostgreSQL. Do not introduce Ray unless RQ benchmarks show a specific unmet requirement.

## Security, privacy and operational controls

Docling supports API-key authentication, CORS configuration, source/target allowlists, sanitized errors, model/config allowlists, disabled remote services by default, and disabled external plugins by default. However, the API key is unset by default and CORS defaults to `*`, so the stock service must not be exposed publicly. [Security-relevant configuration](https://github.com/docling-project/docling-serve/blob/v1.30.0/docs/configuration.md)

For this system:

1. Keep Docling off the public ingress entirely.
2. Require `X-Api-Key` even on the private network.
3. Send file bytes from the worker instead of allowing Docling to fetch arbitrary URLs. This centralizes source allowlisting/authentication and reduces SSRF exposure.
4. Prefetch models, pin revisions/checksums and deny runtime egress.
5. Disable UI, external plugins, custom model configurations, remote services and debug error details.
6. Set hard file/page/time/source limits; defaults are intentionally permissive, including a seven-day maximum document timeout unless configured.
7. Treat submitted documents, ZIP artifacts, scratch files, task results and logs as sensitive. Use bounded retention and never log document bodies or base64 images.
8. Set a dedicated correlation header, but do not propagate user titles or URLs into logs.
9. Review the exact licenses of layout, table, OCR, classifier and VLM artifacts. MIT covers the application code, not every model or transitive dependency.

Telemetry is local by default: Prometheus metrics are enabled; traces and OTLP metrics export are disabled unless configured. Explicitly keep OTLP export disabled during the privacy bake-off and inspect metric/log labels for document-derived values. [Telemetry configuration](https://github.com/docling-project/docling-serve/blob/v1.30.0/docs/configuration.md#telemetry)

## Adapter design

Introduce a provider-neutral `IDocumentParserClient` implementation rather than replacing Reducto-specific code inline.

Recommended boundary:

```ts
type ParsedVisualAsset = {
  kind: "figure" | "table";
  bytes: Uint8Array;
  contentType: string;
  caption: string;
  description?: string;
  pageNumber?: number;
  bbox?: NormalizedBoundingBox;
  providerItemRef: string;
};

type ParsedDocument = {
  provider: "docling" | "reducto";
  providerVersion: string;
  jobId: string;
  durationSec: number;
  pageCount: number;
  chunks: readonly DocumentChunk[];
  visualAssets: readonly ParsedVisualAsset[];
  provenance?: unknown;
  confidence?: unknown;
};
```

This avoids transient provider URLs and keeps downstream Voyage/Cohere embedding behavior unchanged. Store Docling's lossless JSON or a compact provenance projection so table spans and item references are not destroyed when chunks are rendered to Markdown.

The Docling request should initially use:

- PDF/DOCX/PPTX/image allowlist;
- OCR enabled, with a pinned preset/language set;
- accurate table mode;
- heading hierarchy enabled for PDF/image;
- images included at a measured scale;
- picture description enabled with one pinned local preset;
- JSON plus chunks output;
- hybrid chunking with `max_tokens: 400` and the Voyage tokenizer if compatible, otherwise local rechunking with the project's existing token counter;
- async multipart-file submission;
- one document per job until batching is benchmarked.

## Benchmark and acceptance plan

### Corpus

Use only privacy-safe or owner-approved documents. Include the four PDFs currently blocked on Reducto authentication, plus representative historical documents for which stored Reducto output exists:

- 5 born-digital PDFs, including multi-column material;
- 5 scanned/noisy/rotated PDFs;
- 5 PDFs with dense and merged-cell tables;
- 5 PDFs rich in figures, charts and screenshots;
- 5 DOCX files with headings, tables and embedded images;
- 5 PPTX files with grouped shapes, charts, speaker-order ambiguity and embedded images;
- at least 2 long documents near the current corpus maximum page count/file size.

Maintain manually reviewed gold annotations for reading order, headings, tables, figures, captions, page numbers and bounding boxes. Historical Reducto output is a challenger baseline, not ground truth.

### Measurements

| Dimension | Measurement |
|---|---|
| Reliability | Successful terminal result, deterministic retry, no leaked scratch/result artifacts |
| Text | Character/word coverage against gold; OCR error rate for scans |
| Reading order | Pairwise ordering accuracy and manual multi-column review |
| Headings/lists | Type precision/recall and hierarchy accuracy |
| Tables | Table detection precision/recall, cell text accuracy, row/column structure and span accuracy |
| Figures | Detection precision/recall, crop IoU, readability and missing/duplicate crop count |
| Captions/descriptions | Grounded-fact precision, label/value transcription, omission and hallucination review |
| Provenance | Correct page, in-bounds bbox, normalized-coordinate round trip |
| Chunks | 400-token limit compliance, heading/caption context, table header preservation, no empty/duplicate chunks |
| Retrieval | Existing gold queries: text and image recall@10, NDCG@10, and regression against stored Reducto-backed index |
| Performance | Cold/warm seconds per page, OCR vs digital, peak RSS, disk scratch, CPU, queue delay and p95 job latency |
| Recovery | Restart during parse, async result fetch retry, timeout, oversized input, corrupt file and model-missing failure |
| Security | API key rejection, no public route, source validation, disabled remote calls/plugins, egress test and artifact cleanup |

### Promotion gates

Promote Docling from shadow to fallback only if:

- 100% of valid benchmark inputs reach a correctly classified terminal state;
- no figure/table asset required by the visual embedding pipeline is silently skipped;
- page/bbox mapping is correct for all gold assets;
- merged-cell structure is retained in the canonical JSON even when chunk Markdown is flattened;
- description review finds no materially misleading chart/figure claims;
- text and image retrieval do not show a statistically meaningful regression on the gold query set;
- p95 latency and peak memory fit the reserved Dokploy capacity with the rest of the stack under load;
- crash/retry tests are idempotent and leave no stale vectors/assets;
- network inspection shows no unintended document or model traffic leaving the host.

Promote Docling to primary only after at least one normal ingestion cycle runs in shadow without unresolved quality or operational regressions. Keep a feature-flagged parser selection and provider/version metadata so affected documents can be reprocessed precisely.

## Decision

Docling has **all of the core building blocks** needed for this system, and self-hosting it alongside the existing services is technically viable. It does **not yet have proven full functional parity** with Reducto in this corpus. The missing work is concentrated and tractable: a typed Docling adapter, direct crop-artifact ingestion, a pinned local picture-description model, strict production hardening, and an evidence-based quality/performance bake-off.

The recommended next step is a CPU-only, internal-only `msb-docling` shadow deployment with one worker. Run the benchmark before changing the production parser route or rerunning the four failed documents through Docling.

## Source index

- [Docling v2.120.1 release](https://github.com/docling-project/docling/releases/tag/v2.120.1)
- [docling-serve v1.30.0 release](https://github.com/docling-project/docling-serve/releases/tag/v1.30.0)
- [Supported formats](https://docling-project.github.io/docling/usage/supported_formats/)
- [DoclingDocument](https://docling-project.github.io/docling/concepts/docling_document/)
- [Serialization and table spans](https://docling-project.github.io/docling/concepts/serialization/)
- [OCR](https://docling-project.github.io/docling/concepts/OCR/)
- [Figure/table image export](https://docling-project.github.io/docling/_generated/examples/export_figures/)
- [Picture descriptions](https://docling-project.github.io/docling/_generated/examples/pictures_description/)
- [Model catalog](https://docling-project.github.io/docling/usage/model_catalog/)
- [Chunking](https://docling-project.github.io/docling/concepts/chunking/)
- [Confidence scores](https://docling-project.github.io/docling/concepts/confidence_scores/)
- [REST API](https://docling-project.github.io/docling/usage/api_server/rest_api/)
- [docling-serve v1.30.0 configuration](https://github.com/docling-project/docling-serve/blob/v1.30.0/docs/configuration.md)
- [docling-serve v1.30.0 model handling](https://github.com/docling-project/docling-serve/blob/v1.30.0/docs/models.md)
- [docling-serve v1.30.0 deployment examples](https://github.com/docling-project/docling-serve/blob/v1.30.0/docs/deployment.md)
- [Health/readiness implementation](https://github.com/docling-project/docling-serve/blob/v1.30.0/docling_serve/app.py)
- [Docling GPU guide and official benchmark hosts](https://docling-project.github.io/docling/usage/gpu/)
- [Docling MIT license](https://github.com/docling-project/docling/blob/v2.120.1/LICENSE)
- [docling-serve MIT license](https://github.com/docling-project/docling-serve/blob/v1.30.0/LICENSE)
- [Docling model artifacts](https://huggingface.co/docling-project/docling-models)

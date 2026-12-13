# Document-parser alternatives after the CPU Docling table shortfall

**Date:** 2026-08-16

**Scope:** A next-step parsing strategy for `my-second-brain` after CPU-only Docling preserved text and figures well but missed tables on the observed comparison documents (0/1 and 1/4 table recall).
**Source policy:** Primary vendor documentation, vendor-owned source/model cards, and the original ParseBench repository/paper only. Vendor benchmark claims are treated as directional evidence, not as acceptance evidence for this corpus.

## Executive recommendation

Do **not** replace Reducto with another single parser on reputation alone. Use a provider-neutral cascade:

1. **Mistral OCR 4 as the inexpensive managed first pass** for PDFs/scans that need OCR or visual structure. It returns reading-order blocks, Markdown, HTML tables, block boxes, confidence, and extracted image base64 for **$0.004/page**, or **$0.002/page through Batch**. It is the cleanest low-cost fit, but its table cells must be reconstructed from HTML and validated. [Mistral OCR output](https://docs.mistral.ai/studio/document-processing/basic_ocr) [Mistral OCR 4 pricing and deployment](https://mistral.ai/news/ocr-4/)
2. **LlamaParse v2 Agentic as the page-level escalation** when deterministic validators detect a missing or malformed table, poor grounding, or suspicious OCR. It costs **$0.0125/page** (10 credits/page at $1.25/1,000 credits), returns HTML tables, item/cell boxes, saved image assets, async jobs, and quality controls. In the current published ParseBench it has the strongest table score among the evaluated parser products (90.74), including Reducto Agentic (80.42), Azure DI (86.00), AWS Textract (84.58), Mistral OCR 4 (73.94), and LandingAI (73.72). This is useful shortlist evidence, but ParseBench is run by LlamaIndex and does not replace our own same-input bake-off. [LlamaParse pricing](https://developers.llamaindex.ai/llamaparse/general/pricing/) [LlamaParse options](https://developers.llamaindex.ai/llamaparse/parse/guides/configuring-parse/) [ParseBench method and leaderboard](https://github.com/run-llama/ParseBench) [raw results](https://raw.githubusercontent.com/run-llama/ParseBench/main/leaderboard.csv)
3. **Bake off LandingAI ADE Gen2 / DPT-3 Pro and Azure Document Intelligence v4** on the exact table failures before choosing a secondary enterprise provider. LandingAI is the closest native match to our table-cell contract; Azure is the strongest conventional IDP candidate and directly returns figure crops.
4. **Keep PaddleOCR PP-StructureV3 or PaddleOCR-VL 1.6 as the local privacy lane**, not as the presumed accuracy winner. Both support x64 CPU. PP-StructureV3 returns table HTML/cell boxes and images; PaddleOCR-VL is the more capable VLM path but CPU throughput must be measured. There is no primary-source evidence that any self-hosted CPU option is a drop-in Reducto-quality replacement on this corpus. [PP-StructureV3](https://github.com/PaddlePaddle/PaddleOCR/blob/main/docs/version3.x/pipeline_usage/PP-StructureV3.md) [PaddleOCR-VL hardware matrix](https://github.com/PaddlePaddle/PaddleOCR/blob/main/docs/version3.x/pipeline_usage/PaddleOCR-VL.en.md)

The existing OpenRouter vision description and repair stages should remain downstream of parsing. Feed them retained figure/table crops only when needed; do not pay a parser for verbose figure summaries and then describe the same image again.

## The contract the replacement must satisfy

The repository already has the right seam: [`IDocumentParserClient`](../../packages/app/src/ports/document-parser.ts) normalizes parser output before downstream indexing. The required shape is stricter than “return Markdown”:

- ordered document chunks and blocks;
- page provenance and normalized bounding boxes;
- table row/column counts, explicit cells, `rowSpan`/`columnSpan`, header flags, Markdown, and HTML;
- figure/table image URLs or inline bytes;
- page images when requested;
- provider version, job ID, duration, page count, typed retryability;
- PDF, DOCX, and PPTX support;
- compatibility with local asset persistence, OpenRouter figure/table analysis, Voyage text embeddings, and the parallel multimodal embedding path in [`process-document.ts`](../../services/worker/src/inngest/functions/process-document.ts).

Two small architectural corrections are required before adding providers:

- Widen `DocumentParseResult.provider` beyond the current `"reducto" | "docling"` union, preferably to an opaque provider ID plus a capabilities record.
- Keep provider parsing separate from **local normalization**: parse provider HTML into the canonical cell grid, render/crop source pages locally when a provider returns only coordinates, persist source assets immediately, then run local chunking and enrichment. This prevents provider-specific chunking or expiring URLs from becoming database semantics.

## Ranked bake-off shortlist

| Rank | Candidate | Why it is in the bake-off | Main gap | Public parse price |
|---:|---|---|---|---:|
| 1 | LlamaParse v2 Agentic | Strongest current published table result; async; HTML tables; page/item/cell grounding; saved image assets; merge continued tables | Typed spans must be parsed from HTML; hosted/BYOC still uses configured model providers | $0.0125/page |
| 2 | Mistral OCR 4 | Cheapest complete first pass; ordered typed blocks; confidence; HTML tables; direct image base64; batch | No native typed cell array; table span fidelity must be proven | $0.004/page, $0.002 batch |
| 3 | LandingAI ADE Gen2, DPT-3 Pro | Exact row/col/rowspan/colspan and per-cell boxes; grounded hierarchy; async; complex-table positioning | No direct crop bytes; public ParseBench table score trails LlamaParse; variable output-character cost | Typical Standard median $0.015/page; density-dependent |
| 4 | Azure DI `prebuilt-layout` v4 | Native cells/spans/header kinds; Markdown uses HTML tables; figures and downloadable crops; mature async service | Office embedded images are not analyzed; table images still need local crop; regional price/quota | Region-dependent; commonly $0.01/page, verify calculator |
| 5 | PaddleOCR PP-StructureV3 / PaddleOCR-VL 1.6 | Local, Apache-2.0, CPU-supported, Markdown/JSON/HTML/cell boxes/images | CPU latency/capacity and our table recall are unproven; extra service wrapper required | Infrastructure only |

### What image support actually returns

| Candidate | Figure/table coordinates | Figure/crop payload returned directly? | Adapter consequence |
|---|---|---|---|
| Mistral OCR 4 | Yes, typed block boxes | **Yes for extracted images:** base64 when `include_image_base64=true`. A table crop is not a separate documented asset. | Persist returned image bytes; crop tables locally from the retained page using the table box. |
| LlamaParse v2 | Yes, item boxes and optional word/line/cell boxes | **Yes as assets, not inline bytes:** requested screenshot, embedded-image, and layout assets are exposed through temporary presigned URLs. | Download and persist immediately; use a local page crop when the exact provider asset does not match the canonical block box. |
| LandingAI DPT-3 Pro | Yes, normalized block and cell boxes | **No documented crop/image-byte field.** Figure blocks contain transcribed text and generated descriptions. | Render the retained source page and crop locally; send those bytes to the existing OpenRouter vision stage. |
| Azure DI v4 | Yes, figure/table/cell polygons | **Yes for figures:** `output=figures` produces downloadable figure crops. No separate table-crop payload is documented. | Download figure crops; crop tables locally. |
| Google Layout Parser | Yes in the `Document`/layout annotation surface, subject to processor version | **Do not assume durable direct bytes.** The documented output emphasizes annotations/grounding rather than a stable embedded crop contract. | Retain/render the source and crop locally unless the tested processor version proves otherwise. |
| AWS Textract | Yes, geometry for tables, cells, and layout figures | **No.** It returns analysis JSON, not figure/table crop bytes. | Crop locally and construct Markdown/HTML locally. |
| Unstructured OSS | Yes when the selected strategy emits coordinates | **Yes:** `hi_res` can emit image/table payloads as base64. | Decode and persist before chunking, because element-level image metadata can otherwise be lost. |
| PaddleOCR PP-StructureV3 | Yes, layout/table/cell boxes | **Yes in local result objects:** image regions/page images are available in-process rather than via hosted temporary URLs. | Persist locally inside the service wrapper; no provider egress or expiring URL. |

This distinction matters for cost and quality: a generated figure description is not a substitute for the original crop, and a bounding box is enough only when the original page bytes have been retained.

### Why LlamaParse Agentic, not LandingAI, is the escalation choice

LandingAI has the **cleaner response contract**. ADE Gen2 DPT-3 Pro is GA on the v2 endpoint as `dpt-3-pro-latest`; it returns a page/block/cell tree, each table cell has native `row`, `col`, `rowspan`, and `colspan`, and each cell has a normalized source box. Tables default to HTML, preserving merged cells. [DPT-3 Pro request](https://docs.landing.ai/dpt3/parse) [ADE Gen2 response](https://docs.landing.ai/dpt3/parse-response) [Gen2 launch/status](https://landing.ai/blog/introducing-agentic-document-extraction-gen2)

LlamaParse is recommended for escalation because the problem to solve is **accuracy after the cheap pass**, not adapter convenience:

- the published deterministic ParseBench result is materially stronger for tables (90.74 Agentic versus 73.72 for the tested LandingAI pipeline), while also stronger overall and in visual grounding;
- it supports explicit aggressive/agentic table parsing, HTML tables, continued-table merging, page/item/cell boxes, parse concerns/metadata, saved screenshots/embedded/layout images, timeouts, webhooks, and per-page cost optimization;
- its fixed Agentic price ($0.0125/page) is predictable and lower than LandingAI's documented Standard median ($0.015/page), while LandingAI cost grows with returned Markdown characters.

This is an **inference from current official interfaces and the published benchmark**, not proof that LlamaParse will beat DPT-3 Pro on our two failure families. The ParseBench LandingAI run may not yet reflect the exact DPT-3 Pro snapshot now exposed by the v2 API. Therefore DPT-3 Pro remains in the bake-off and must be tested with the returned `metadata.model_version` pinned in results.

## Candidate-by-candidate fit

### 1. Mistral OCR 4.x

**Fit:** Best low-cost first pass.

- The current OCR endpoint accepts PDFs, images, DOCX, PPTX, uploads, URL inputs, and base64. It returns per-page Markdown, dimensions, images, tables, headers/footers, hyperlinks, confidence, and optional paragraph-level blocks in reading order. Blocks include typed labels and boxes; `table_format="html"` preserves an HTML representation. `include_image_base64=true` directly returns extracted image bytes. [OCR processor](https://docs.mistral.ai/studio/document-processing/basic_ocr)
- OCR 4 is priced at $4/1,000 pages and Batch receives a 50% discount. Mistral says an enterprise self-managed build runs in one container, but it does not publish CPU/RAM/GPU requirements; treat it as a commercial deployment, not an available open-weight CPU image. [OCR 4 announcement](https://mistral.ai/news/ocr-4/)
- The docs use `mistral-ocr-latest`, while the pinned model card exposes `mistral-ocr-4-0`. Production should request a pinned ID when the account supports it, record the returned model, and alert on alias drift. The page's “OCR 4.1” marketing label is not enough to invent a new API ID.
- Mistral directly returns figure/image base64 and figure boxes. Tables are HTML/Markdown payloads referenced from blocks; create the typed cell grid by parsing HTML `rowspan`/`colspan`. If table crop bytes are needed, crop locally from a retained page render using the table block box.
- Account limits are plan-specific; run the bake-off with both synchronous and Batch paths and record pages/minute, 429 retry hints, result retention, and actual billed pages.

### 2. LandingAI ADE Gen2 / DPT-3 Pro

**Fit:** Best native semantic mapping; secondary accuracy finalist.

- The **current product is ADE Gen2 Parse v2 with DPT-3 Pro**, not DPT-2. Official examples use `dpt-3-pro-latest`, and metadata returns a snapshot such as `dpt-3-pro-20260710`. DPT-3 Pro is GA; DPT-3 Fast was preview-targeted for August 2026 and intelligent routing later in 2026, so neither should be assumed production-ready without account verification. [current Parse v2](https://docs.landing.ai/dpt3/parse) [Gen2 rollout status](https://landing.ai/blog/introducing-agentic-document-extraction-gen2)
- The response contains reading-order Markdown, pages, blocks, normalized grounding, per-line atomic grounding, failed-page status, exact table cells and spans, and exact model/billing metadata. [Parse response](https://docs.landing.ai/dpt3/parse-response)
- Figures are represented as grounded figure blocks with transcribed text and generated descriptions. **The Parse response does not document direct figure crop bytes.** Render the source page and crop it from the normalized box; then pass those bytes to the existing OpenRouter vision stage.
- Pricing is complexity-aware. Priority costs 1 credit/page plus 0.5 credits per 1,000 output characters; Standard async costs 0.5 plus 0.25/1,000 characters. LandingAI documents a median of 1.5 Standard credits for a typical business document. At $0.01/credit that is a typical $0.015/page, but dense table pages cost more. Billing metadata exposes the exact total. [Gen2 credit consumption](https://docs.landing.ai/dpt3/credit-consumption) [plans and credit price](https://docs.landing.ai/ade/ade-pricing)
- Enterprise supports customer VPC/on-prem/air-gapped deployment; hosted ZDR and exact rate limits are plan features. [deployment options](https://landing.ai/blog/introducing-agentic-document-extraction-gen2)

### 3. LlamaParse v2

**Fit:** Recommended difficult-page escalation.

- Parse v2 is an async create/poll API with structured failure states. Results can expand per-page Markdown/text, structured items, metadata, usage, images, XLSX, and output PDF. Saved images are returned through temporary presigned URLs and should be fetched into local asset storage immediately. [REST API](https://developers.llamaindex.ai/llamaparse/parse/guides/api-reference/)
- Output controls include HTML tables, continued-table merging, screenshots, embedded images, layout crops, word/line/cell boxes, spatial text, page ranges, job timeouts, webhooks, and cost optimization. [configuration](https://developers.llamaindex.ai/llamaparse/parse/guides/configuring-parse/)
- Table spans and header roles are not exposed as the same explicit typed grid as LandingAI/Azure. Parse and validate table HTML, retaining the provider item and grounded-cell references.
- Agentic is 10 credits/page at $1.25/1,000 credits = $0.0125/page; Cost-effective is $0.00375/page. The first pass should remain Mistral because it is cheaper and directly returns image base64; only failed pages should pay Agentic pricing. [pricing](https://developers.llamaindex.ai/llamaparse/general/pricing/)
- Enterprise BYOC uses Kubernetes/Helm, but official configuration supports external OpenAI, Anthropic, and Google integrations; do not call it offline self-hosting without verifying the purchased topology and egress.

### 4. Azure Document Intelligence v4

**Fit:** Strong enterprise/table finalist.

- `prebuilt-layout` returns Markdown, sections, reading-order content, tables with row/column indices and spans, header kinds, confidence, cell/table boxes, figures, and page provenance. Markdown represents tables as HTML specifically to preserve merged cells. `output=figures` creates downloadable figure crops. [layout model](https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/prebuilt/layout?view=doc-intel-4.0.0)
- It supports PDF, images, DOCX, XLS/XLSX, PPTX, and HTML, but official limits say linked/embedded images in Office files are not analyzed. Keep a native Office extraction lane or convert to PDF before relying on figure completeness. [service limits](https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/service-limits?view=doc-intel-4.0.0)
- Paid S0 supports large async requests and defaults to 15 analyze transactions/second; quota can be raised. Connected and disconnected containers exist, but remain paid Azure products rather than open local models. [containers](https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/containers/install-run?view=doc-intel-4.0.0) [disconnected containers](https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/containers/disconnected?view=doc-intel-4.0.0)
- Azure prices vary by region/commitment. Use the [official pricing calculator](https://azure.microsoft.com/en-us/pricing/details/document-intelligence/) for the deployment region and store actual billable pages; do not bake a global constant into routing.

### 5. Google Document AI Layout Parser

**Fit:** Good hierarchy/RAG option; not in the first bake-off.

- The Gemini Layout Parser returns a document tree, hierarchy-aware chunks, OCR, tables, figures, and optional table/image annotations. It supports PDF, HTML, DOCX, PPTX, and spreadsheets, but PDF tables spanning pages can be split and nested Office tables are limited. Online PDF processing is capped at 15 pages; batch supports 500 pages. [Layout Parser](https://docs.cloud.google.com/document-ai/docs/layout-parse-chunk)
- The current `Document` schema can represent table-cell row and column spans and normalized bounding polygons, but the exact Layout Parser version/options must be verified because the quickstart documents version-dependent bounding-box support. [Document schema](https://docs.cloud.google.com/document-ai/docs/reference/rest/v1/Document) [version notes](https://docs.cloud.google.com/document-ai/docs/layout-parse-quickstart)
- Layout Parser costs $10/1,000 pages and initial chunking is included. Default quotas are project/region-specific and usually adjustable. [pricing](https://cloud.google.com/document-ai/pricing) [quotas](https://docs.cloud.google.com/document-ai/quotas)
- Google states synchronous documents are processed in memory, batch data has a one-day failsafe TTL, and customer data is not used to train Document AI. [security](https://docs.cloud.google.com/document-ai/docs/security)
- Figure/image annotations and boxes are useful, but for a stable provider-neutral adapter retain/render the source and crop locally unless the tested processor version proves a durable image-byte response.

### 6. AWS Textract

**Fit:** Table-specific challenger, not a full parser replacement.

- `AnalyzeDocument` returns cells, merged cells, row/column indices and spans, table/header/title/footer/summary relationships, geometry, and confidence. `LAYOUT` adds figures, tables, headings, lists, and implied reading order. [tables](https://docs.aws.amazon.com/textract/latest/dg/how-it-works-tables.html) [layout](https://docs.aws.amazon.com/textract/latest/dg/how-it-works-analyzing.html)
- It does not return Markdown, figure captions, or figure crop bytes. Build Markdown/HTML and crop the retained source locally. It accepts PDF/TIFF asynchronously through S3 and images synchronously; it is not a DOCX/PPTX parser.
- The Oregon public example charges $0.015/page for Tables; Layout is free when combined with Tables. [pricing](https://aws.amazon.com/textract/pricing/)
- Use it only if the internal corpus shows a distinct table family that it solves more reliably than LlamaParse/Azure. Otherwise its missing RAG and figure surface adds adapter work without enough upside.

### 7. Unstructured

**Fit:** Broad local utility/baseline, not the accuracy escalation.

- OSS `partition_pdf` supports `fast`, `hi_res`, and `ocr_only`; only `hi_res` extracts PDF tables, with HTML in `text_as_html`, coordinates, and optional image/table base64. The official docs warn that `hi_res` can have difficulty ordering multi-column documents. [partitioning](https://docs.unstructured.io/open-source/core-functionality/partitioning) [image/table extraction](https://docs.unstructured.io/open-source/how-to/extract-image-block-types)
- It supports many formats and can run locally, but OSS has no managed async job system; wrap it in the existing worker queue. Persist image payloads before local chunking because chunking can discard element-level image metadata.
- Its clean provider adapter and privacy are useful, but the published behavior offers no evidence that its CPU table path will fix the Docling failure set. Treat it as a baseline or file-format utility.

## Stronger self-hosted CPU options

### PaddleOCR PP-StructureV3 / PaddleOCR-VL 1.6

This is the only local CPU route worth an immediate controlled experiment:

- PP-StructureV3 detects 20+ layout categories, restores multi-column reading order, emits Markdown/JSON, table HTML, cell boxes, OCR text/confidence, image objects, and page-continuation metadata. Its official model tables include CPU inference timings, and PaddleOCR is Apache-2.0. [PP-StructureV3](https://github.com/PaddlePaddle/PaddleOCR/blob/main/docs/version3.x/pipeline_usage/PP-StructureV3.md) [license](https://github.com/PaddlePaddle/PaddleOCR/blob/main/LICENSE)
- PaddleOCR-VL 1.6 is a 0.9B VLM parser with supported x64 CPU inference through PaddlePaddle, Transformers, or `llama.cpp`; the official high-throughput service path is GPU-oriented. [hardware matrix](https://github.com/PaddlePaddle/PaddleOCR/blob/main/docs/version3.x/pipeline_usage/PaddleOCR-VL.en.md)
- Current ParseBench reports PaddleOCR-VL 1.6 table 67.77 and Docling-models 66.41: a small public-benchmark edge, but far below LlamaParse Agentic and not proof of better recall on our pages. CPU throughput and memory still require measurement. [raw ParseBench results](https://raw.githubusercontent.com/run-llama/ParseBench/main/leaderboard.csv)

Recommended local test: PP-StructureV3 first on all known failed table crops; then PaddleOCR-VL 1.6 only on misses. Do not deploy another always-on 6 GiB service until it wins the internal acceptance set with an acceptable pages/minute rate.

Other open-weight parsers can score highly, but are not clean CPU recommendations: KDL Frontier Parser Nano is AGPL-3.0, Chandra OCR 2 is a 5B model whose documented throughput uses an H100 and whose weights have commercial restrictions, and Infinity Parser2 Pro is 35B BF16. [KDL model card](https://huggingface.co/KDLAI/KDL-Frontier-Parser-nano) [Chandra model card/license](https://huggingface.co/datalab-to/chandra-ocr-2) [Infinity Parser2 Pro](https://huggingface.co/infly/Infinity-Parser2-Pro)

## Proposed staged architecture

```text
source file / URL
  -> retain original bytes + renderable page source
  -> cheap/native preflight (file type, extractable text, page count)
  -> Mistral OCR 4 first pass (or local native/Docling lane for privacy-only docs)
  -> normalize blocks, HTML tables, boxes, figures into IDocumentParserClient result
  -> deterministic validators
       table count / table-region presence
       rectangular grid + span coverage
       non-empty row/column count
       OCR-token coverage and duplicate-cell checks
       bbox bounds / reading-order monotonicity
  -> if a page fails: LlamaParse Agentic on only that page or crop
  -> if still ambiguous: existing OpenRouter table/figure vision repair + human-review flag
  -> persist canonical assets and parser provenance
  -> local chunking -> Voyage text + multimodal embeddings -> Qdrant/Postgres
```

Operational rules:

- Store provider, exact model/version, request options, page numbers, duration, billed units, and completion/failure reason per attempt.
- Never compare raw confidence or cosine scores across providers. Confidence only gates within a provider/version and after calibration.
- Retry 429/5xx/timeouts with bounded exponential backoff and jitter; do not fail over an active request and create duplicate billable work. Use a deterministic `(document, page, provider, model, options)` idempotency key.
- Fetch temporary image URLs immediately, verify content type/size, store locally, and pass the same bytes to OpenRouter and image embedding.
- Keep page-level routing. A 100-page report with two failed tables should not pay the expensive parser for all 100 pages.
- Keep a privacy policy route: `local-only`, `regional-cloud`, or `general-cloud`. Provider fallbacks must never silently weaken the selected privacy class.

## Bake-off and acceptance plan

### Frozen corpus

Build a frozen, manually labeled set before integration work:

- the two observed Docling failures (0/1 and 1/4);
- every current Reducto failure and retry document;
- 30–50 representative pages stratified by born-digital/scanned, borderless/wired, merged/nested headers, rotated text, dense tables, multi-column pages, figures/charts, and multilingual content;
- include full pages **and** oracle table crops so table-region recall is separated from structure recognition.

### Runs

Run the same bytes with version pins and cache disabled through:

1. current Reducto configuration (reference, not assumed truth);
2. current Docling baseline;
3. Mistral OCR 4 pure extraction (`include_blocks`, HTML tables, image base64, confidence);
4. LlamaParse v2 Cost-effective and Agentic (HTML tables, cell boxes, saved embedded/layout images);
5. LandingAI ADE Gen2 DPT-3 Pro Priority and Standard using the same model snapshot;
6. Azure DI v4 `prebuilt-layout` with HTML Markdown and figure output;
7. local PP-StructureV3, then PaddleOCR-VL 1.6 on the same failed pages.

Google, AWS, and Unstructured join only if a finalist misses a document family they plausibly address.

### Metrics

- **Table detection:** table-count exact match, precision/recall by page and region IoU. A missed table scores zero.
- **Structure:** GriTS/TEDS on HTML, exact row/column count, cell precision/recall/F1, exact `rowspan`/`colspan`, merged-header association.
- **Content:** normalized cell edit distance/CER, OCR token coverage, hallucinated/duplicated cell rate.
- **Document:** text omission/hallucination, heading/list fidelity, reading-order edit distance, page provenance and bbox accuracy.
- **Figures:** region recall/IoU, availability and validity of crop bytes, visible-text coverage, and whether the existing OpenRouter description stage can consume the retained crop.
- **Operations:** success/partial/failure count, retry count, p50/p95 seconds/page, peak CPU/RAM/GPU, pages/minute, billed units, and observed 429/quota behavior.

### Proposed gates

These are engineering acceptance gates, not vendor claims:

- recover every known 0/1 and 1/4 table in the frozen failure set;
- at least 95% table-region recall and no lower recall than current Reducto on the broader set;
- at least 90% cell F1 and 95% exact span accuracy on detected tables;
- no material regression in text completeness, reading order, figure recall, or crop usability versus the better of current Docling/Reducto;
- zero unaccounted terminal failures and complete provider/version/cost provenance;
- the cascade must be cheaper than sending every page to the expensive finalist and must meet the backfill throughput window under observed quotas.

Do not select from vendor aggregate scores. Select from this frozen corpus, using the same source bytes, normalization, timeout, retry policy, and scoring code for every provider.

## Decision after the bake-off

- If **Mistral first pass + LlamaParse failed-page escalation** meets the gates, make that the managed default and retain Azure/LandingAI only as optional enterprise/privacy routes.
- If **DPT-3 Pro** uniquely fixes the merged/dense tables, use it as the escalation provider despite its higher variable cost; its native cell schema reduces normalization risk.
- If **Azure DI** ties on accuracy, prefer it where native figure crops, regional controls, or disconnected-container licensing matter.
- If **PaddleOCR** wins enough of the failure corpus and meets CPU throughput, keep a local lane for sensitive documents and use managed escalation only when policy allows.
- If none meets the gates, keep Reducto for the hard-table cohort while using Mistral or Docling for ordinary documents. A partial provider split is safer than declaring a lower-recall full replacement.

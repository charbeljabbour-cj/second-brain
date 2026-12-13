# Docling performance-parity plan for document tables

Date: 2026-08-16

Status: research and benchmark plan; no parser/deployment change is authorized by this note

## Decision

Do not replace Reducto yet. Keep the deployed Docling service as the text/figure-capable shadow parser and run a table-focused improvement program in this order:

1. verify whether the two reported failures are real misses, taxonomy differences, or adapter/serialization losses;
2. preserve the lossless table grid/spans and test the layout detector independently from table reconstruction;
3. A/B cell matching, TableFormer V2, and a higher-accuracy layout preset on the exact failed pages;
4. test a strict-schema agentic repair lane through the existing vision pipeline;
5. add a page-level Granite Docling challenger/cascade on dedicated GPU capacity;
6. promote only after an independently labelled corpus meets localization and structure thresholds.

The strongest immediate conclusion is diagnostic: `table_mode=accurate` is already enabled in the production client, so simply “turning on accurate TableFormer” cannot fix the observed 0/1 and 1/4 results. TableFormer reconstructs a table after the layout stage has supplied a table region. A missing `Table` item can therefore originate in layout detection, table reconstruction, document assembly, chunk mapping, or the local adapter—not necessarily in TableFormer itself.

## What the current result proves—and does not prove

The shadow run parsed all three PDFs, matched page counts, achieved text F1 of 0.779–0.923, and matched or exceeded the stored Reducto figure count. The two table-bearing inputs produced one Docling table against four stored Reducto table assets and zero against one. These are useful regression signals, but the “recall” denominator is Reducto's stored block classification, not manually adjudicated ground truth. It cannot distinguish:

- a true table missed by Docling;
- a chart/figure that Reducto labelled as a table;
- duplicate or split Reducto table assets;
- a table Docling detected but the adapter did not expose as a `Table` block;
- one multi-page table represented as one item by one parser and several by the other.

The current benchmark also counts blocks only. It does not compare table bounding boxes, cell text, row/column topology, merged cells, headers, or continuation across pages. Treat 0/1 and 1/4 as **failed Reducto-relative count agreement**, not established table recall. This caveat matters because the independent [OmniDocBench dataset](https://github.com/opendatalab/OmniDocBench) annotates both table bounding boxes and table recognition content—exactly the two tasks the current count metric conflates.

## Current parser contract and where quality can be lost

The provider-neutral contract preserves block type, text, page/bounding-box provenance, an optional image, confidence, and provider item reference. That is sufficient for retrieval and visual-asset indexing, but it has no first-class table grid, spans, header roles, or continuation relationship. The current Docling adapter reads `data.grid`, keeps only cell text, pads a rectangle, and emits Markdown. It does not retain row/column spans. Therefore a structurally correct Docling table can be flattened into an incorrect Markdown table after conversion, particularly for merged cells.

The current request already sets:

- `do_ocr=true`;
- `table_mode=accurate`;
- embedded images and full-page images;
- `images_scale=2`;
- Markdown table chunking;
- Standard pipeline implicitly, because no VLM pipeline is requested.

The live pinned container reports `docling-serve 1.30.0`, `docling-jobkit 3.3.0`, `docling-slim 2.118.0`, `docling-core 2.91.0`, and `docling-ibm-models 3.13.3`. Its baked artifact directory currently contains the Heron layout weights and TableFormer V1 accurate/fast weights. It does **not** contain Egret, TableFormer V2, Granite Docling, or Granite Vision artifacts. This means the most promising challengers require a new immutable image/model cache; sending their preset names to the current offline container would not be a valid experiment.

Docling Serve v1.30.0 documents `accurate` as the default table mode and exposes `table_cell_matching`, `table_structure_preset`, `layout_preset`, and `pipeline` as separate controls. Its default server settings select `tableformer_v1_accurate` and `docling_layout_default`. See the tagged [v1.30.0 request options](https://github.com/docling-project/docling-serve/blob/v1.30.0/docs/usage.md) and [v1.30.0 server defaults](https://github.com/docling-project/docling-serve/blob/v1.30.0/docling_serve/settings.py).

Before changing models, retain the complete Docling JSON for benchmark runs and record the counts at each boundary:

1. raw layout predictions labelled `table`;
2. assembled `document.tables`;
3. hybrid-chunk references to those table items;
4. normalized `DocumentBlock(type="Table")` values;
5. stored visual assets.

This will identify the failing stage rather than tuning downstream TableFormer for an upstream layout miss.

## Standard pipeline levers

### 1. Keep accurate mode as the baseline

Docling describes `TableFormerMode.ACCURATE` as the default, slower, higher-quality choice for difficult structures. The current client already asks for it, so retain it as the control rather than treating it as a new experiment. Docling's official [advanced-options guide](https://docling-project.github.io/docling/usage/advanced_options/#control-pdf-table-extraction-options) documents both modes.

The original TableFormer paper reports TEDS improvements on PubTabNet from 91% to 98.5% for simple tables and 88.7% to 95% for complex tables. Those results demonstrate the model's table-structure capability after a table crop exists; they do not measure end-to-end table detection on our documents and are not comparable to Reducto-relative block counts. See [TableFormer: Table Structure Understanding with Transformers](https://arxiv.org/abs/2203.01017).

### 2. A/B table-cell matching

Docling defaults to matching predicted structure back to native PDF cells. Its documentation explicitly says disabling matching can improve output when multiple columns are erroneously merged, while Docling Serve warns that matching can break output when PDF cells are merged across table columns. Run both:

- `table_cell_matching=true`: best candidate for clean born-digital PDFs whose text cells align with the visual grid;
- `table_cell_matching=false`: candidate for merged, irregular, borderless, or corrupted PDF text cells, letting the structure model define cells.

This lever can improve cell topology and content assignment. It should not be expected to recover a page for which layout detection produced no table region.

### 3. Upgrade and isolate layout detection

The Standard pipeline runs preprocessing, OCR, layout detection/post-processing, table structure, assembly, then reading order. Docling's current model catalog identifies Heron as the default layout model and offers `layout_egret_large` as a higher-accuracy preset. The installed Docling 2.118.0 source supports Heron and Egret presets, and the v1.30.0 server accepts `layout_preset`, but the deployed artifact directory contains only Heron. See the official [Docling model catalog](https://docling-project.github.io/docling/usage/model_catalog/#usage-examples) and [installed-version pipeline options](https://github.com/docling-project/docling/blob/v2.118.0/docling/datamodel/pipeline_options.py).

Recommended experiment:

- control: deployed default layout + TableFormer accurate;
- challenger A: higher-accuracy layout preset + TableFormer accurate;
- challenger B: same higher-accuracy layout + cell matching off.

Score table bounding-box precision/recall at IoU 0.5 before scoring cells. If a challenger raises table localization but not cell structure, TableFormer/cell matching is the remaining problem. If localization does not improve, use the VLM cascade rather than continuing to tune TableFormer.

The DocLayNet paper is relevant evidence for why layout coverage matters: its diverse, human-annotated corpus was designed because layout models trained mainly on scientific documents lost accuracy on diverse layouts. It does not prove any specific Docling preset will win on our corpus. See [DocLayNet](https://arxiv.org/abs/2206.01062).

### 4. Treat OCR as a source-conditioned lever

Docling supports automatic OCR plus Tesseract, EasyOCR, RapidOCR, SuryaOCR and other backends; engine support and languages differ. Its current options also distinguish full-page OCR from layout/PDF-aware regions and use an OCR-specific render scale. See [Docling OCR](https://docling-project.github.io/docling/concepts/OCR/) and the [model catalog](https://docling-project.github.io/docling/usage/model_catalog/#ocr-engines).

Use an input classifier rather than one global OCR setting:

- born-digital PDF with a healthy text layer: `do_ocr=true`, `force_ocr=false`; keep native text and OCR only bitmap regions;
- scan or page with near-zero native text: test full-page OCR at the engine's documented scale and correct languages;
- mixed PDF: test PDF-aware/layout-region OCR;
- poor small text: compare auto, RapidOCR, and Tesseract/EasyOCR on manually transcribed cells.

Inference: OCR may improve cell text on scans, but it is unlikely to recover a born-digital table that the layout model never labelled as a table. Forcing OCR globally can replace usable native text, increase latency, and confound the table experiment.

### 5. Do not confuse export image scale with detector accuracy

The client already requests `images_scale=2`, the server's configured maximum. Docling documents `images_scale` as the resolution of generated page/element images; its export example states scale 1 is approximately 72 DPI. In the Standard pipeline, the layout detector consumes the page image through its own model preprocessor, while the scale is also used to retain/export page and item crops. See the official [figure/table export example](https://docling-project.github.io/docling/_generated/examples/export_figures/) and [tagged Standard pipeline source](https://github.com/docling-project/docling/blob/v2.120.1/docling/pipeline/standard_pdf_pipeline.py).

The Standard source routes `images_scale` into page preprocessing as well as retained/generated images, but the layout model also applies its own model preprocessor. Therefore neither “scale is export-only” nor “higher scale improves table recall” should be assumed. Keep the deployed scale 2 as the control, A/B scale 1 and 2 while measuring peak memory, and do not exceed the server's configured maximum without a deliberate deployment change. Scale is clearly useful for sharper diagnostic crops and VLM/table-crop challengers. If preprocessing is needed, render only failed pages at controlled DPI, normalize PDF rotation, and test deskew/contrast variants as separate inputs. Record the transform so bounding boxes can be mapped back. This preprocessing recommendation is an inference and must be validated; Docling does not document a general deskew switch that guarantees improved table detection.

### 6. Reading order and enrichment are downstream of localization

Docling stores reading order in the `body` tree, while the Standard pipeline applies its reading-order model after page assembly. Table/picture captions and picture descriptions can make retrieval richer, but neither picture enrichment nor heading hierarchy creates missing table regions. See [DoclingDocument concepts](https://docling-project.github.io/docling/concepts/docling_document/) and [enrichment features](https://docling-project.github.io/docling/concepts/enrichment/).

For parity with Reducto, retain the project's existing OpenRouter figure descriptions, add a table-specific summary only after table structure is validated, and index both faithful HTML/JSON and a natural-language summary. Reducto itself distinguishes table structure from agentic table enhancement and recommends HTML/JSON for complex tables; its `dynamic` format selects Markdown only for simpler tables. See Reducto's official [quickstart](https://docs.reducto.ai/quickstart) and [table-output formats](https://docs.reducto.ai/v/legacy/parsing/configs/table-output-formats).

## VLM and model-upgrade options

### StandardPdfPipeline versus Granite Docling

The Standard pipeline is a staged, debuggable path: native PDF cells/OCR, layout detection, TableFormer, assembly, and reading order. It is currently strong on our text and figures and should remain the default control.

The VLM pipeline renders each page and uses a vision-language model to produce the structured document, replacing the Standard layout/OCR/TableFormer chain. IBM describes Granite Docling as a 258M-parameter end-to-end converter that emits DocTags and preserves tables, math, code, and hierarchy. See IBM's [Granite Docling documentation](https://www.ibm.com/granite/docs/models/docling) and Docling's [pipeline guide](https://docling-project.github.io/docling/examples/agent_skill/docling-document-intelligence/pipelines/).

This makes Granite Docling a credible independent error path for pages missed by the Standard layout detector. IBM's pinned model card reports FinTabNet-at-150-DPI TEDS structure 0.97 and TEDS with content 0.96 for Granite Docling, versus 0.82 and 0.76 for SmolDocling, and layout recall 0.89 versus 0.82. That supports testing Granite rather than its predecessor, but it does not establish that it will beat Reducto on our tables: these are crop/dataset-specific model-card metrics, not our end-to-end detection task. See the pinned [Granite Docling model card](https://huggingface.co/ibm-granite/granite-docling-258M/blob/22024b72fd91f56b255e6fcd98e822fa6723a773/README.md#L276-L309).

### Recommended cascade

Build a page-level cascade, not an immediate whole-document replacement:

1. Run the Standard pipeline once and preserve its strong text, figures, provenance, and native cell evidence.
2. Flag suspicious pages using benchmark-only ground truth initially; later use source-independent signals such as table-like layout candidates, dense aligned numeric tokens, a figure classified as a screenshot/table, or a document type expected to contain tables but returning none.
3. Send only flagged page images at a pinned resolution to Granite Docling.
4. Convert its DocTags table back into the normalized representation with page coordinates.
5. Deduplicate Standard and VLM tables by page, bounding-box overlap and normalized cell-text similarity.
6. Prefer Standard native text for ordinary paragraphs; prefer the better-scoring table candidate based on structure validation, not provider identity.

This is an inference-driven architecture. Its benefit is that independent pipelines can have uncorrelated misses; its risks are added latency, VLM hallucination, page-coordinate reconciliation, and harder observability.

### Pragmatic challenger using the existing vision pipeline

Before provisioning a GPU, test a worker-owned agentic repair lane through the project's existing OpenRouter vision client. This is not “Docling alone”; it is a **Docling+ cascade**, and it is the closest architectural analogue to Reducto's documented agentic table correction:

1. retain Docling Standard output and the full-page image;
2. send only a flagged page or table crop to the existing vision client;
3. require a strict schema containing table presence, normalized bounding box, rows, cells, row/column spans, header roles, and a confidence/abstention reason;
4. reconcile every returned cell against Docling native/OCR tokens and retain the page/crop as provenance;
5. reject or queue human review when numeric values are unsupported, dimensions are inconsistent, or the model does not meet the confidence gate;
6. deduplicate repaired and native Docling tables by page, overlap, and normalized content similarity.

Reducto's official configuration describes agentic table processing as an added vision-model correction pass, which supports this architecture as a parity experiment. Docling separately documents OpenAI-compatible VLM execution, but keeping the repair lane in the worker lets the current Docling service remain offline and preserves the existing model-routing, structured-output, retry, and completion-reason controls. See [Reducto agentic modes](https://docs.reducto.ai/configs/parse/agentic-modes) and [Docling VLM pipeline options](https://docling-project.github.io/docling/examples/agent_skill/docling-document-intelligence/pipelines/).

Benchmark this lane with the currently configured vision model and at least one higher-quality challenger. Do not assume a larger model wins: score grounded cell accuracy, abstention quality, latency, and per-page cost. If it closes the failed-page gap, it is the fastest path to Reducto parity without a new GPU. Granite Docling should still be evaluated later as a deterministic, pinned, self-hosted error path.

### Table-specific VLM challenger

Current Docling documentation also lists a Granite Vision 4.1 4B table-structure option. The installed `docling-jobkit 3.3.0` has a built-in `tableformer_v2` preset, and `docling-slim 2.118.0` defines its corresponding `docling_tableformer_v2` options. However, neither TableFormer V2 nor Granite Vision weights are present in the deployed offline artifact directory. These are post-detection table recognizers, not proof of better end-to-end table localization. Build a separate immutable challenger containing the exact weights and test them after the layout experiment; do not send their preset names to the current container and rely on runtime downloads. See the official [model catalog](https://docling-project.github.io/docling/usage/model_catalog/#table-structure), [Docling 2.118.0 pipeline options](https://github.com/docling-project/docling/blob/v2.118.0/docling/datamodel/pipeline_options.py), and [docling-jobkit 3.3.0 preset registry](https://github.com/docling-project/docling-jobkit/blob/v3.3.0/docling_jobkit/convert/manager.py).

### Version discipline

The deployed image is pinned to the Docling Serve v1.30.0 digest. Live package inspection confirms `docling-slim 2.118.0`, `docling-core 2.91.0`, `docling-ibm-models 3.13.3`, and `docling-jobkit 3.3.0`; the Serve package constraint permits `docling-slim >=2.118.0,<3.0.0`. Therefore current 2.120.1 behavior must not be assumed available in the deployed image even when a preset name exists in newer documentation. See the [docling-serve v1.30.0 release](https://github.com/docling-project/docling-serve/releases/tag/v1.30.0) and [tagged pyproject.toml](https://github.com/docling-project/docling-serve/blob/v1.30.0/pyproject.toml).

Upgrading from 2.118.0 to 2.120.1 is not itself an evidence-backed table-recall fix: the [2.120.1 release](https://github.com/docling-project/docling/releases/tag/v2.120.1) is a release-CI correction, while [2.120.0](https://github.com/docling-project/docling/releases/tag/v2.120.0) adds selection/configuration capabilities and heading work rather than claiming a table-recall model improvement. Upgrade to unlock controlled challengers, then measure them.

Before any upgrade experiment, capture from the running image:

- exact Docling, docling-core, docling-ibm-models and OCR package versions;
- exact model repository revisions/checksums;
- live `/version` or equivalent image metadata;
- pipeline/preset IDs accepted by the live OpenAPI schema.

Then build one immutable challenger image with explicit versions and pre-fetched model artifacts. Docling Serve states that its standard image contains only default models and missing extra models cause runtime errors; it recommends building or mounting pre-downloaded models for production. See the tagged [model-handling guide](https://github.com/docling-project/docling-serve/blob/v1.30.0/docs/models.md). Do not mutate the current image's model directory in place.

## Capacity and GPU implications

The current deployment has one Uvicorn worker, three CPU threads, a 6 GiB memory limit and a ten-minute document timeout. The 127-page Standard parse took 177.2 seconds, about 0.72 pages/s. That is a valid observation for this service, not a general Docling benchmark.

Docling supports CPU, CUDA and XPU for TableFormer; its GPU guide says layout batching benefits from GPU, while table batching currently does not use GPU batching. It recommends an OpenAI-compatible inference server for VLM GPU utilization and exposes separate concurrency/page-batch controls. The official published throughput examples used 64–128 GiB RAM and GPUs including L40S 48 GiB, RTX 5090 and RTX 5070; they are not capacity predictions for this 6 GiB CPU container. See [Docling GPU support](https://docling-project.github.io/docling/usage/gpu/).

Capacity recommendation:

- keep `msb-docling-standard` on CPU for the established path;
- deploy `msb-docling-vlm` separately, internal-only and API-key protected;
- run Granite Docling behind a dedicated GPU inference service (for example vLLM as documented by Docling), with no public port;
- use a bounded queue and per-page cascade concurrency rather than allowing the worker to flood the GPU;
- persist an immutable, checksummed model cache and warm it before readiness;
- keep document and page timeouts separate and record GPU OOM/retry events;
- scale Standard and VLM independently.

Do not load Granite Docling or a 4B Granite Vision model into the existing 6 GiB container without a measured peak-RSS/VRAM bake-off. The official sources do not publish a minimum RAM/VRAM guarantee for our exact combination, so any concrete allocation must come from measurement. Start the acceptance environment with at least the GPU class already available operationally, cap one conversion at a time, measure peaks, then raise concurrency.

## Benchmark and acceptance plan

### Corpus

Create a frozen, versioned corpus with manual annotations, including all failed pages plus at least:

- 25 clean born-digital tables;
- 25 scanned/photographed tables;
- 20 borderless or lightly ruled tables;
- 20 tables with row/column spans and multi-row headers;
- 10 multi-page continuation tables;
- 10 rotated/skewed/low-resolution pages;
- hard negatives: charts, grids, forms and aligned prose that are not tables;
- representative PDF, DOCX and PPTX files from the actual Reader library.

Two people should label table presence, page/bounding box, logical rows/columns, spans, header cells and exact cell text; adjudicate disagreements. Freeze hashes and never tune against the hidden test split.

### Metrics

Measure stages separately:

- **Detection:** table precision/recall/F1 using page and bbox IoU thresholds (0.5 and 0.75), plus false positives on hard negatives.
- **Structure:** TEDS and/or GriTS topology/content metrics, with exact row/column/span accuracy. The original [GriTS work and PubTables-1M repository](https://github.com/microsoft/table-transformer) provides structure-aware metrics and annotations.
- **Content:** normalized cell character error rate and exact numeric-cell accuracy; separately score OCR and native PDFs.
- **Reading order/provenance:** item-order accuracy, page correctness and bbox error.
- **Retrieval:** fixed queries requiring facts found only in table cells; Recall@10 and nDCG@10 with the existing embedding/reranking stack.
- **Operations:** p50/p95 seconds per page, peak RSS/VRAM, failure/retry rate, queue delay and cost per 1,000 pages.

Use the official [docling-eval](https://github.com/docling-project/docling-eval) tooling where practical; it already supports OmniDocBench, DocLayNet, FinTabNet, PubTabNet and Pub1M evaluation. Add the private corpus as a separate dataset rather than mixing its scores with vendor claims.

### Experiment matrix

Hold versions and input bytes fixed, and run:

| ID | Pipeline | Layout | Table model | Cell matching | OCR | Purpose |
|---|---|---|---|---|---|---|
| S0 | Standard | deployed default | TableFormer accurate | true | current auto | production control |
| S1 | Standard | deployed default | TableFormer accurate | false | current auto | merged/native-cell failure |
| S2 | Standard | higher-accuracy supported preset | TableFormer accurate | true | current auto | layout recall |
| S3 | Standard | higher-accuracy supported preset | TableFormer accurate | false | current auto | combined Standard challenger |
| O1 | Standard | best S* | TableFormer accurate | best S* | explicit OCR, source-conditioned | scan/cell text only |
| V1 | VLM | n/a | Granite Docling full-page | n/a | VLM | independent page conversion |
| C0 | Cascade | best Standard | existing vision pipeline on flagged pages | best S* | source-conditioned | fastest agentic-repair route |
| C1 | Cascade | best Standard | Granite Docling on flagged pages | best S* | source-conditioned | self-hosted production challenger |
| T1 | Standard/crop cascade | best Standard | TableFormer V2 in an immutable challenger | A/B | source-conditioned | newer structure challenger only |
| T2 | Standard/crop cascade | best Standard | Granite Vision table model on dedicated GPU | n/a | source-conditioned | independent crop-level structure path |

Run each configuration at least twice after warm-up; report first-run model-load latency separately. Preserve raw JSON, DocTags, table crops, rendered overlays, logs and exact model revisions for every case.

### Promotion gates

Set the final thresholds with product owners before viewing test results. A reasonable initial gate is:

- table-detection recall at least 0.95 and precision at least 0.95 on the private test set;
- no material regression in the already-strong text and figure metrics;
- merged-cell/header topology at least equal to the adjudicated Reducto baseline;
- table-only retrieval Recall@10 non-inferior to Reducto within a predeclared margin;
- zero silent table loss at the adapter boundary;
- p95 latency, peak memory and queue backlog within the deployment SLO;
- all failed parses explicitly retryable or terminal with observable reasons.

“Beat Reducto” should mean statistically better on this frozen private test set under the same annotations and metrics. Reducto's official documentation says its agentic table mode performs a second VLM reconstruction pass for difficult structures and supports HTML/JSON formats; it does not publish a directly comparable score for our corpus. See [Reducto agentic modes](https://docs.reducto.ai/configs/parse/agentic-modes) and its [table-output formats](https://docs.reducto.ai/configs/parse/table-output-formats).

Do not compare Reducto's vendor-reported RD-TableBench score with TableFormer or Granite FinTabNet TEDS. Reducto documents RD-TableBench as 1,000 annotated table images placed into whitespace-padded PDFs, which largely bypasses the full-page table-detection and reading-order problem seen here; the metric is also different. See Reducto's [RD-TableBench article](https://reducto.ai/blog/rd-tablebench) and [official benchmark repository](https://github.com/reductoai/rd-tablebench). Reducto's hosted defaults also evolve and can be version-pinned, so record the exact Reducto model version used in every comparison. See [Reducto model versions](https://docs.reducto.ai/reference/model-versions) and [changelog](https://docs.reducto.ai/reference/changelog). Any public Docling, Granite Docling, TableFormer or Reducto benchmark must remain contextual evidence, not a cross-vendor winner claim.

## Recommended implementation sequence

1. **One day: truth and instrumentation.** Manually adjudicate the five Reducto-labelled assets in the two failed documents. Render both providers' boxes/crops. Prove where each table disappears. Preserve Docling spans/HTML instead of reducing every table to Markdown.
2. **One to two days: Standard A/B.** Expose `table_cell_matching`, `layout_preset`, and `table_structure_preset` in a benchmark-only client; build a separate image with checksummed Egret and TableFormer V2 artifacts; and run S0–S3 plus T1 on failed pages and hard negatives.
3. **One day: OCR slice.** Run O1 only on scanned/low-text pages. Do not use OCR changes to explain born-digital layout misses.
4. **One to two days: existing-vision repair.** Add a benchmark-only, strict-schema table repair lane and run C0 on flagged pages, with grounding and abstention checks.
5. **Two to four days: self-hosted VLM challenger.** Build an immutable VLM image and dedicated internal GPU service; run V1, then C1 with bounded page-level concurrency.
6. **One week: labelled acceptance.** Complete the corpus, run blind evaluation, inspect retrieval impact and calculate capacity. Only then decide whether to make the cascade primary or leave Reducto primary with Docling fallback.

## Bottom line

Matching Reducto is plausible but not established. The current evidence says Docling is already competitive enough for text and figures, while table handling needs a properly localized diagnosis. The best near-term path is **Standard pipeline + better layout experiment + cell-matching/TableFormer V2 A/B**, followed by a **strict-schema existing-vision repair lane** and then a **Granite Docling page-level GPU cascade** for genuinely missed tables. The most important correctness change is to preserve structured table data through the parser contract and evaluate against human labels; otherwise model improvements can be hidden—or losses can be introduced—by the Markdown adapter and count-only benchmark.

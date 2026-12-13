# Docling vs. stored Reducto benchmark

Date: 2026-08-16

Status: implemented and deployed as a shadow parser; Reducto remains the production default

## Outcome

Self-hosted Docling is now integrated behind the provider-neutral document-parser port and deployed as an internal-only service. Figure descriptions reuse the existing OpenRouter vision pipeline and the currently configured `~google/gemini-flash-latest` model. The shadow benchmark reads existing documents and Reducto assets but does not write documents, assets, embeddings, or vectors.

Docling is viable as a fallback for text and figures, but the three-document comparison does not justify making it primary yet. After correcting an adapter text-coverage defect:

- all three inputs parsed successfully;
- page counts matched Reducto exactly;
- text recall ranged from 0.892 to 0.942;
- text F1 ranged from 0.779 to 0.923;
- figure-count recall was 1.0 for every document;
- table-count recall was only 0.0 to 0.25 on the two table-bearing inputs.

The table result measures agreement with stored Reducto asset classification, not independent ground truth. A manually labelled table corpus is still required to distinguish true Docling misses from provider taxonomy differences.

## Production implementation

The implementation includes:

- a provider-neutral `IDocumentParserClient` contract;
- Reducto and Docling adapters behind that contract;
- typed Zod validation of Docling task, status, converted-document, and chunk responses;
- private multipart uploads from the worker to Docling rather than allowing Docling to fetch arbitrary URLs;
- async Docling submission and polling;
- inline figure and table crop handling;
- page and bounding-box provenance;
- a converted-document coverage fallback when hybrid chunks contain less than 80% of the converted text;
- existing Gemini/OpenRouter figure descriptions before text/image embedding;
- a read-only production benchmark runner;
- an explicit parser switch, with `DOCUMENT_PARSER_PRIMARY=reducto` retained in production.

The deployed Docling service is CPU-only, internal-only, API-key protected, and pinned to `docling-serve-cpu:v1.30.0` by immutable digest. It runs with one Uvicorn worker, three CPU threads, and a 6 GiB memory limit. Its baked model path is not shadowed by a runtime volume.

Primary implementation files:

- `packages/app/src/ports/document-parser.ts`
- `packages/clients/src/docling/docling-client.ts`
- `packages/clients/src/docling/schemas.ts`
- `packages/clients/src/reducto/document-parser-adapter.ts`
- `services/worker/src/inngest/functions/process-document.ts`
- `services/worker/src/document-parsing/benchmark.ts`
- `scripts/benchmark-docling.ts`
- `infra/docker-compose.dokploy-app.yml`
- `docs/adr/0015-self-host-docling-behind-document-parser-port.md`

## Benchmark method

The benchmark selected three completed production PDFs that already had Reducto visual assets. For each input it:

1. obtained the current temporary Reader `raw_source_url` and downloaded the source into the worker boundary;
2. sent PDF bytes to the private Docling service;
3. normalized Docling text, tables, figures, pages, and bounding boxes;
4. enriched Docling figures through the existing configured vision pipeline;
5. compared the candidate output with stored Reducto document text, page metadata, and visual-asset counts;
6. emitted metrics without mutating production state.

Acceptance thresholds were:

- text recall at least 0.8;
- candidate-to-baseline word-count ratio from 0.7 through 1.5;
- exact page count;
- figure-count recall at least 0.8;
- table-count recall at least 0.8.

Text precision, recall, and F1 use case-folded alphanumeric word multisets. Visual recall compares counts rather than asset-level identity, so it is a screening metric rather than a final quality evaluation.

## Final results

| Document | Pages | Reducto words | Docling words | Text precision | Text recall | Text F1 | Word ratio | Figures | Tables | Duration | Result |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| Create An AI Learning Culture | 18 | 3,131 | 4,420 | 0.666 | 0.940 | 0.779 | 1.412 | 20; recall 1.0 | 0/0; recall 1.0 | 42.4 s | Pass |
| Adversarial Machine Learning | 127 | 56,477 | 52,759 | 0.955 | 0.892 | 0.923 | 0.934 | 11; recall 1.0 | 1/4; recall 0.25 | 177.2 s | Fail: table recall |
| 2026 Agentic Coding Trends Report | 18 | 3,854 | 4,508 | 0.805 | 0.942 | 0.868 | 1.170 | 8; recall 1.0 | 0/1; recall 0.0 | 28.4 s | Fail: table recall |

Aggregate outcome: 3/3 parsed successfully and 1/3 passed every threshold. The other two failed only the Reducto-relative table-count threshold.

## CPU parity experiment outcome

The follow-up experiment implemented every CPU-compatible lever from the parity plan. The GPU-backed Granite Docling cascade was intentionally deferred because the production host has no GPU. The tested lanes were:

- Heron with and without cell matching;
- Egret Large with and without cell matching;
- Egret Large with TableFormer V2;
- forced RapidOCR;
- Heron plus strict-schema, grounded OpenRouter vision repair;
- forced RapidOCR plus the same grounded vision repair.

All model artifacts are pinned and baked into the internal image. Vision proposals are accepted only when the response is schema-valid, bounding boxes and spans are valid, token coverage is at least 0.7, confidence is at least 0.7, and every numeric value is supported by parser/OCR evidence.

### 18-page table-bearing document

| Variant | Tables vs. Reducto | Text recall | Duration | Outcome |
|---|---:|---:|---:|---|
| Heron V1, matching, page images enabled | 0/1 | 0.897 | 91.1 s | No table gain; page rendering dominated latency |
| Heron V1, no matching | 0/1 | 0.897 | 27.0 s | Cell matching was neutral |
| Egret Large V1, matching, cold load | 0/1 | 0.897 | 300.7 s | No quality gain and impractical cold CPU latency |
| Egret Large V1, no matching, warm | 0/1 | 0.897 | 23.8 s | No table gain |
| Egret Large + TableFormer V2, warm | 0/1 | 0.897 | 22.7 s | No table gain |
| Heron V1, forced OCR | 0/1 | 0.858 | 240.9 s | Slower and lower text recall |
| Heron V1 + grounded vision | 0/1 | 0.897 | 25.3 s | Detected one table; rejected unsupported numeric cells |
| Forced OCR + grounded vision | 0/1 | 0.805 | 266.9 s | Still rejected unsupported numeric cells |

The warm Egret durations exclude its initial 300.7-second model/pipeline load, so they do not make Egret an attractive cold-start default. The vision layer used 3,962 tokens without OCR and 4,036 with OCR. Both responses completed with `finish_reason=stop`; neither was accepted because numeric evidence was incomplete.

### 127-page table-bearing document

| Variant | Tables vs. Reducto | Text recall | Duration | Outcome |
|---|---:|---:|---:|---|
| Heron V1, no matching | 1/4 | 0.885 | 167.3 s | No table gain |
| Heron V1, forced OCR | n/a | n/a | >600 s | Hit the service timeout; process recycled without OOM |
| Heron V1 + grounded vision | 1/4 | 0.875 | 239.8 s | No table gain; correctly abstained on three contents/list pages |

The large Egret and Egret/TableFormer repeats were stopped by design after the 18-page gate showed zero table improvement and a 300.7-second cold CPU cost. This avoided spending roughly another full timeout window per non-promising lane. The large grounded-vision run used 4,698 tokens and added no false positive tables.

### Decision

No CPU variant cleared the 0.8 table-recall promotion threshold. Reducto therefore remains primary, Docling remains an internal shadow/fallback, and grounded vision repair remains disabled by default. The implemented repair path is safe to retain for future labelled-corpus work because it abstains or rejects unsupported output rather than fabricating table cells.

## Defects exposed and fixed during the bake-off

The production shadow run found integration defects that unit fixtures did not initially expose:

1. A persistent model-cache mount hid the models bundled in the Docling image. The service now uses the image's bundled artifacts.
2. The configured model-artifact path did not match the pinned container. It now points to `/opt/app-root/src/.cache/docling/models`.
3. Real Docling converted items can contain nullable image fields. The boundary schema now accepts that valid response.
4. Reader document URLs are authenticated application endpoints, not public PDFs. The worker now uses Readwise's temporary `raw_source_url`, downloads it inside the authenticated boundary, and falls back to the Reader raw endpoint when needed.
5. Hybrid chunks could contain almost only visual references while the converted document contained the full text. The adapter now measures hybrid text coverage and rebuilds bounded text chunks from the converted document when coverage is below 80%, then appends the visual blocks.
6. Docling Serve's allowed-preset registry treated `layout_egret_large` as an engine kind instead of constructing its object-detection options. The deployment now registers an explicit, typed custom Egret preset against the pinned model artifact.
7. Offline hybrid chunking initially had tokenizer files but no immutable `refs/main` cache pointer. The image now writes the pinned revision pointer and initializes the tokenizer without network access.
8. Deep numeric constraints in the strict JSON schema were rejected by the selected Gemini provider. The remote schema now enforces structure while local Zod and grounding validation enforce numeric ranges, sizes, spans, confidence, and evidence requirements.
9. Returning every page image materially increased latency. Page rendering is now requested only for the vision-repair lane and is reused within a benchmark control/repair pair.

The fifth correction materially changed the benchmark. Before it, text recall was 0.146, 0.025, and 0.203 on the three documents. After it, recall was 0.942, 0.892, and 0.940 respectively.

## Recommendation

Keep Reducto primary for now and use Docling as a deployed shadow/fallback parser. The next promotion gate should be a manually labelled corpus containing:

- digital tables;
- scanned tables;
- borderless and multi-page tables;
- charts that resemble tables;
- merged cells;
- multi-column reading order;
- DOCX and PPTX embedded visuals.

For that corpus, measure asset-level localization and semantic correctness rather than count recall alone. The current CPU experiments have ruled out cell-matching changes, Egret Large, TableFormer V2, forced OCR, and the current grounded-vision candidate selector as sufficient replacements. A future GPU-backed Granite page cascade should be evaluated only when GPU capacity is available.

## Verification

- Focused TypeScript typecheck: passed.
- Focused parser, benchmark, and document-pipeline tests: 53 passed, 0 failed.
- Focused Biome check: no errors; existing naming/complexity warnings remain.
- Dependency audit: no known vulnerabilities.
- TypeScript typecheck: passed across all configured packages.
- GitHub image builds and production deployments: passed through revision `4dd463a`.
- Live services after deployment: worker, API, workflows, and Docling all running and healthy.
- Live CPU envelope: three cores saturated; peak observed memory 4.79 GiB of the 6 GiB limit; no OOM kills.
- Offline tokenizer initialization: passed from the pinned cache with no Hugging Face network access.
- Production parser selector: Reducto.

## Primary references

- [Docling Serve v1.30.0](https://github.com/docling-project/docling-serve/releases/tag/v1.30.0)
- [Docling REST API](https://docling-project.github.io/docling/usage/api_server/rest_api/)
- [Docling figure and table export](https://docling-project.github.io/docling/_generated/examples/export_figures/)
- [OpenRouter structured outputs](https://openrouter.ai/docs/guides/features/structured-outputs)
- [Gemini structured output schema](https://ai.google.dev/gemini-api/docs/structured-output)
- [Readwise Reader API](https://readwise.io/reader_api)

# PaddleOCR vs Reducto production benchmark

Date: 2026-08-16  
Environment: production CPU host, private `msb-paddleocr` service, 6 GiB cgroup  
Decision: keep Reducto as the production primary parser; retain PaddleOCR as the self-hosted shadow/privacy lane.

## Outcome

PaddleOCR PP-StructureV3 is now deployable on the current CPU host without provider fees or document egress. It is operationally stable and its text extraction cleared the acceptance threshold on both 18-page comparison documents. It did not reach Reducto parity for visual-region coverage, and neither tested CPU layout model reconstructed the four table-of-contents regions in the 127-page NIST document as structured tables.

The service therefore must not replace Reducto globally yet. It is useful today for private/local text extraction and as a shadow parser while an ensemble or deterministic escalation policy is developed.

## Production configuration

- PaddlePaddle `3.3.1`, PaddleOCR `3.7.0`, PaddleX `3.7.0`.
- `PP-DocLayout-M` layout detector with a `0.2` confidence threshold.
- `PP-OCRv5_mobile_det` and `PP-OCRv5_mobile_rec` at a 960-pixel detector input.
- High-accuracy table structure and cell models remain enabled.
- One PDF page is sent per request, sequentially, to bound memory.
- oneDNN is disabled because the pinned PaddlePaddle CPU PIR path fails on the enabled detector stack.
- Models and the visualization font are baked into the image; the running service has no public port or runtime model-download dependency.
- Existing vision analysis remains responsible for figure descriptions after parsing.

Paddle's official model table describes `PP-DocLayout-M` as the balanced 23-class model and lists the compact English five-class `PicoDet_layout_1x` separately. The official serving documentation supports self-hosted pipeline deployment. [Layout models](https://paddlepaddle.github.io/PaddleOCR/main/en/version3.x/module_usage/layout_detection.html) [PP-StructureV3](https://paddlepaddle.github.io/PaddleX/3.3/en/pipeline_usage/tutorials/ocr_pipelines/PP-StructureV3.html) [Serving](https://paddlepaddle.github.io/PaddleX/3.5/en/pipeline_deploy/serving.html)

## Root-cause fixes made during the benchmark

1. Disabled the broken PaddlePaddle 3.3.1 CPU oneDNN/PIR path after reproducing `ConvertPirAttribute2RuntimeAttribute not support [pir::ArrayAttribute<pir::DoubleAttribute>]`.
2. Added build-time real-inference smoke testing so a healthy HTTP process cannot hide an inference failure.
3. Baked the lazily loaded table-orientation model into the offline image.
4. Split PDFs into one-page requests to prevent cgroup OOM kills.
5. Replaced server OCR models and the large layout model with bounded CPU models.
6. Added a local DejaVu font and forced visualization during the image smoke test to eliminate runtime font downloads.
7. Downloaded public document URLs at the worker boundary. This fixed the Anthropic report's `HTTP 422 Invalid input file` failure and keeps the private parser independent of external URL access.
8. Raised the OCR input from 736 to 960 pixels, lowered layout/text thresholds, and retained all detected labels. This raised text recall on the Microsoft document from `0.781` to `0.835`.

The oneDNN failure matches an open upstream PaddlePaddle CPU inference issue rather than an application-data error. [PaddlePaddle issue 77340](https://github.com/PaddlePaddle/Paddle/issues/77340)

## Frozen comparison corpus

| Document | Pages | Reducto words | Reducto figures | Reducto tables |
| --- | ---: | ---: | ---: | ---: |
| Create An AI Learning Culture | 18 | 3,131 | 18 | 0 |
| 2026 Agentic Coding Trends Report | 18 | 3,854 | 8 | 1 |
| Adversarial Machine Learning (targeted pages only) | 127 | 56,477 | 11 | 4 |

The pass gates were text recall at least `0.80`, word-count ratio between `0.70` and `1.50`, exact page count, figure recall at least `0.80`, and table recall at least `0.80`.

## Measured results

### Balanced general layout: `PP-DocLayout-M`

| Document | Text recall | Precision | Word ratio | Figures | Tables | Duration | Result |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Create An AI Learning Culture | 0.835 | 0.883 | 0.946 | 14/18 (0.778) | 1 detected; Reducto baseline 0 | 587 s | Fail: figure recall |
| 2026 Agentic Coding Trends Report | 0.881 | 0.954 | 0.924 | 2/8 (0.250) | 1/1 structured | 592 s | Fail: figure recall |

The unexpected extra table in the Microsoft report is a taxonomy disagreement and another reason not to infer parity from count alone.

### English five-class layout challenger: `PicoDet_layout_1x`

| Document | Text recall | Precision | Word ratio | Figures | Tables | Duration | Result |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Create An AI Learning Culture | 0.803 | 0.979 | 0.820 | 12/18 (0.667) | 4 detected; Reducto baseline 0 | 504 s | Fail: figure recall/taxonomy |
| 2026 Agentic Coding Trends Report | 0.860 | 0.917 | 0.938 | 6/8 (0.750) | 2 detected; Reducto baseline 1 | 554 s | Fail: figure recall/taxonomy |

The English model recovered the important architecture diagram and the large icon pages missed by `PP-DocLayout-M`, but regressed the Microsoft document and over-produced table regions. It is not suitable as the sole primary parser.

### Targeted 127-page table check

The full 127-page document would take roughly an hour at the observed CPU rate, so the four Reducto table regions were checked directly on pages 5–7:

- English five-class model: pages were classified as text/list/figure; zero structured tables.
- Balanced general model: pages were classified as header or individual text blocks; zero structured tables.
- Reducto baseline: four table regions across those pages.

These are table-of-contents grids rather than conventional data tables, but they remain a real parser-taxonomy gap. The self-hosted lane preserves most of their text; it does not preserve Reducto's structured-table representation.

## Capacity and cost

- Balanced configuration observed peak: approximately 2.27 GiB during the 36-page run.
- English configuration observed peak: approximately 2.12 GiB.
- Both completed with zero OOM events and zero container restarts under the 6 GiB limit.
- Balanced throughput: about 0.031 pages/second, or 1.8 pages/minute, on the four allocated CPU cores.
- Marginal provider cost is zero. The real costs are host CPU/RAM and queue latency.

## Recommendation

1. Keep `DOCUMENT_PARSER_PRIMARY=reducto` for now.
2. Keep the deployed `PP-DocLayout-M` lane internal and available for privacy-sensitive/local parsing and shadow comparison.
3. Do not add the English five-class model as a second always-on service. If pursued, load it only as a figure detector and fuse its image boxes with the general model's text/table output.
4. Add deterministic escalation based on missing visual regions, suspicious giant low-text blocks, and table-structure checks. Escalate only failed pages to Reducto or another managed parser.
5. Re-run the frozen gate after an ensemble/adapter improvement. Promotion requires all gates on all documents, not merely successful inference.

This achieves an essentially free self-hosted parser lane, but not a truthful drop-in Reducto replacement yet.

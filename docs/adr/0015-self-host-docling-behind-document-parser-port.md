# Self-host Docling behind the document parser port

Status: Accepted for shadow evaluation

## Context

Document ingestion called Reducto directly and depended on Reducto block fields. This made provider comparison difficult and tied visual-asset persistence to expiring provider URLs. We need a self-hosted parser candidate without changing retrieval quality or silently replacing the current production parser.

## Decision

Document parsing uses one provider-neutral port with normalized chunks, blocks, bounding boxes, and either URL-backed or inline image sources. Reducto and Docling are adapters behind that port. Reducto remains the production default while `DOCUMENT_PARSER_PRIMARY=docling` is an explicit later cutover.

Docling Serve v1.30.0 is digest-pinned on an internal-only network. It runs one Uvicorn worker, three Docling threads, and a 6 GiB memory limit. The live host had 15.25 GiB total and 7.39 GiB available before deployment, so benchmarks must run sequentially and resource usage must be observed before increasing concurrency.

Docling exports embedded figure images and page images. The adapter preserves embedded pictures and crops tables or figures from page images when necessary. Extracted figures and charts run through the existing OpenRouter-backed `image_vision_analysis` pipeline before text and image embeddings. Vision failure degrades to the parser caption rather than discarding a valid document parse.

A read-only benchmark runner compares Docling plus vision against already stored Reducto results. It measures text precision/recall, word-count ratio, page count, figure/table recall, chunk count, and latency. It does not update documents, vectors, or source assets. Docling cannot become primary until representative documents pass the recorded thresholds and the host retains safe memory headroom.

## Consequences

Parser-specific response shapes no longer leak into retrieval and asset storage. Inline crops are durable before embedding, and the same vision semantics are used for ordinary images and document figures. We can benchmark or replace providers without rewriting the downstream pipeline.

The service adds a sizable local model footprint and CPU/RAM pressure. The current 15 GiB host is adequate only for a conservative single-job shadow lane; sustained or concurrent parsing may require a separate compute node. Reducto remains available until the live benchmark and operational soak establish Docling quality and stability.

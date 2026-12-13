# Second Brain

A full-stack, multimodal knowledge synthesis and applied AI workspace built with TypeScript, Bun, PostgreSQL, Qdrant, Neo4j, and Inngest.

## Highlights

- **Hybrid multimodal ingestion & retrieval:** Processes documents, audio/podcasts, videos, and web sources into PostgreSQL (Drizzle ORM, 35 migrations), Qdrant (vector search), and Neo4j (knowledge graph), with Cohere/ZeroEntropy reranking and self-hosted PaddleOCR / Docling parsers.
- **Evidence-grounded synthesis & recall:** Automatically extracts claims with explicit trust states, synthesizes topic pages with versioned source evidence, computes citation coverage on generated answers, and drives spaced-repetition recall cards.
- **Durable async orchestration:** Inngest workflows + dedicated API, worker, and workflow services with Clerk auth, Prometheus/Grafana/Vector observability, and Docker Compose deployment profiles.
- **Evaluation & architecture rigor:** Includes an automated retrieval/answer evaluation harness (`scripts/run-eval.ts`), document-parser benchmarks (`scripts/benchmark-*.ts`), isolated PGlite DB regression tests, and 15 Architecture Decision Records (`docs/adr/`).

---

## Quick Start

Install dependencies with:

```bash
bun install
```

Start the local stack from the project root with:

```bash
bun run dev
```

That command starts the data stores, waits for them to become healthy, runs migrations, and then launches the frontend, API, worker, workflows, and Inngest dev server.

If common dev ports such as `3000` or `5173` are already in use, the script automatically switches to free local ports and prints them in the terminal.

## Knowledge workspace

Today highlights recent topics related to your projects, reading history, and due recall cards. Use Ctrl+K or ⌘K to search. The Atlas opens source evidence, topic history, and comparisons between versions. Ask supports quick answers, deep research, comparison, and exploration. Select a source or topic before asking to constrain retrieval.

Citation coverage measures the share of generated lines whose references and quoted excerpts could be matched to retrieved passages. The reader still needs to judge whether the excerpts support the conclusion. A failed sync leaves the answer visible only until navigation. Older browser-only chats remain readable on the original device.

Projects accept comma-separated interests. Recall draws on supported or reviewed claims that have evidence. A missed card returns in ten minutes. Successful reviews increase the interval up to 180 days. Creator checks for repeated phrases in up to 200 recent drafts and summarizes prior outcomes by angle and format. Internal review, publishing approval and scheduling are separate actions.

### Release and verification

Apply the journaled migrations through `0035_learning_notebook` before serving the new API and frontend. The new table holds notes, applications, projects, reading history, recall ratings and Ask turns. Clerk identities have separate notebooks. Local HMAC requests share the local owner notebook. The underlying source library and Creator workspace remain shared.

Run the following checks from the repository root with Bun 1.4.5.

```bash
bun install --frozen-lockfile
bun run check
bun run db:check
bun run build
bun test
bun scripts/run-eval.ts --sample
```

The database regression test uses an isolated PGlite instance. The sample evaluation uses simulated responses. To benchmark your library, configure the API environment and use a private directory outside the checkout. Review the generated questions, expected document IDs and optional required terms before running a live evaluation. The suite can contain private topic names.

```bash
bun scripts/benchmark-knowledge.ts --prepare --suite "$HOME/brain-questions.json"
# Live runs send data to configured providers and may incur charges.
bun scripts/benchmark-knowledge.ts --live --suite "$HOME/brain-questions.json" --mode research --output "$HOME/brain-report.json"
```

The report includes retrieval and citation recall, missing terms, elapsed time, answer tokens and provider-reported answer cost where available. It excludes upstream embedding, planning and reranking costs. Use the same reviewed suite to compare modes or specify an answer model with `--model`.

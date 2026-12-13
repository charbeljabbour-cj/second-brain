# Readwise Reader → Human‑in‑the‑Loop Distiller (Cloudflare Free Tier)
*A detailed project breakdown for auto‑generating 3–7 highlight candidates + 1 summary highlight for every Reader item, with your approval step before pushing to Readwise and archiving the Reader item.*

---

## 0) Problem & outcome

### Problem
You have a growing Reader inbox (~200 items). If you **don’t highlight**, the content **never becomes usable “knowledge” inside Readwise**.

### Outcome
A private web app that:
1. Pulls items from **Reader** (Inbox/Later).
2. Generates **3–7 highlight candidates** + **1 summary highlight**.
3. Lets you **approve/edit/reject** (human in the loop).
4. On approval: **creates highlights in Readwise** and **archives the Reader document**.

---

## 1) High-level architecture

```
Browser UI (Cloudflare Pages)
   ↕ (HTTPS)
API (Cloudflare Worker / Pages Functions)
   ↕
D1 (Queue + proposals + approvals)
   ↕                         ↕
Readwise Reader API           Readwise Highlights API
(list docs + fetch html)      (create highlights)
```

### Why this stack
- **Free hosting** for a personal tool (Pages + Workers + D1).
- **Always-on** URL.
- Simple “single-user” system with minimal ops overhead.

---

## 2) Key capabilities (what the app does)

### A) Backfill your existing ~200 Reader items (burn-down mode)
- Sync all docs in `location=new` and `location=later` into a local queue.
- Store only metadata first; fetch content when needed.

### B) Distill highlights (but do not publish)
For each document:
- Pull `html_content` (Reader API parameter `withHtmlContent=true`).
- Generate:
  - **3–7 “verbatim” quotes** (highlight candidates)
  - **1 summary highlight** (your distilled takeaway)
- Store candidates in the DB with `status="awaiting_approval"`.

### C) Review & approve (human-in-loop)
- You see the article + the proposed highlights.
- You can:
  - edit the text
  - delete a candidate
  - regenerate (optional)
  - approve

### D) Commit (only after approval)
- Push highlights into Readwise via `POST /api/v2/highlights/`.
- Archive the Reader doc by **upserting** it via `POST /api/v3/save/` with `location="archive"` (and optionally add a tag like `distilled/approved`).

---

## 3) Detailed API plan

### 3.1 Reader API (v3) usage

#### Document LIST
Used to fetch backlog + to fetch a single doc’s content.
- `GET https://readwise.io/api/v3/list/`
- Filters you’ll use:
  - `location=new|later`
  - `pageCursor=...` (pagination)
  - `withHtmlContent=true` (to get `html_content`)
  - `tag=` with empty value to find untagged docs (optional)

Also note: highlights/notes created inside Reader are “Documents” too; they have `parent_id` set. You’ll want to filter to `parent_id == null` for “real” docs.

#### Document SAVE (create / upsert)
Used to archive and optionally tag/attach a summary.
- `POST https://readwise.io/api/v3/save/`
- Important fields:
  - `url` (unique identifier — typically the original/source URL you saved)
  - `location` (`new`, `later`, `archive`, `feed`)
  - `tags` (optional)
  - `summary` (optional)
  - `notes` (optional)

The endpoint returns `201` for create or `200` if the document already exists, and docs indicate several fields overwrite existing metadata (title/author/etc.), which makes it usable as an “upsert.”

**Practical note:** store both `source_url` and Reader `url` from LIST. When archiving, attempt SAVE with `url=source_url` first; if missing/weird (some emails), fallback to the document’s `url`.

---

### 3.2 Readwise API (v2) usage

#### Highlight CREATE
- `POST https://readwise.io/api/v2/highlights/`
- Send `{"highlights":[...]}`
- For each highlight:
  - `text` (required)
  - `title`, `author` (recommended)
  - `source_url` (recommended so it attaches to the correct source)
  - `note` (optional; you can add inline tags here)

**Deduping:** Readwise dedupes by `title/author/text/source_url`. You can also set `highlight_url` to make repeated “regenerations” update instead of duplicating.

#### Rate limits
Readwise API default base rate is 240 req/min, but some list endpoints are stricter (20/min). This matters for backfills.

---

## 4) Data model (Cloudflare D1)

### Table: `documents`
- `doc_id` (TEXT PK) — Reader document id
- `source_url` (TEXT)
- `reader_url` (TEXT) — the internal Reader URL from LIST
- `title` (TEXT)
- `author` (TEXT)
- `category` (TEXT)
- `location` (TEXT)
- `tags_json` (TEXT)
- `word_count` (INT)
- `reading_progress` (REAL)
- `saved_at` (TEXT)
- `updated_at` (TEXT)
- `status` (TEXT) — `queued | proposing | awaiting_approval | committed | skipped | error`
- `last_error` (TEXT)

### Table: `proposals`
- `proposal_id` (TEXT PK)
- `doc_id` (TEXT FK)
- `type` (TEXT) — `highlight | summary`
- `rank` (INT) — 1..7, summary=0
- `text` (TEXT)
- `confidence` (REAL) — optional
- `rationale` (TEXT) — optional (“why this is a good highlight”)
- `created_at` (TEXT)

### Table: `approvals`
- `proposal_id` (TEXT FK)
- `approved` (INT 0/1)
- `edited_text` (TEXT NULL)
- `approved_at` (TEXT)

### Optional table: `runs` / `errors`
To track retries, failures, rate-limit backs offs, etc.

---

## 5) Worker endpoints (your app’s API)

### `POST /api/sync`
- Pulls docs from Reader LIST for `location=new` and `location=later`
- Paginates with `pageCursor`
- Upserts into `documents` table as `status="queued"`

### `POST /api/propose/:doc_id`
- Fetch doc via Reader LIST `id=<doc_id>&withHtmlContent=true`
- Generate 3–7 highlights + 1 summary
- Write into `proposals`
- Set `documents.status="awaiting_approval"`

### `GET /api/next`
- Returns next document in `awaiting_approval`
- Includes proposals + metadata

### `POST /api/commit/:doc_id`
Body includes approvals + edited_text.
Steps:
1) Validate: at least 1 highlight approved (or allow “summary only” if you want)
2) Call Readwise Highlight CREATE with all approved highlights
3) Call Reader SAVE to set:
   - `location="archive"`
   - `tags=["distilled/approved"]` (optional)
   - `summary="<your summary highlight>"` (optional)
4) Mark doc as `committed`

### `POST /api/skip/:doc_id`
Marks doc as skipped (doesn’t change Reader).

---

## 6) Human-in-loop UX (what it looks like)

### Screen 1: Queue
- counts by status
- “Sync backlog” button
- “Review next” button

### Screen 2: Review
Layout:
- Left: article preview + “Open in Reader”
- Right: editable list of proposed highlights + summary

Controls:
- checkboxes to approve
- inline edit per highlight
- delete highlight
- regenerate proposals (optional)
- **Approve & Archive**
- Skip

Keyboard shortcuts (high ROI for clearing 200 items):
- `A` approve & archive
- `S` skip
- `E` focus edit
- `N` next

---

## 7) Backlog burn-down strategy (your 200 items)

### Phase 1: Fast queue build
- Run `/api/sync` once to pull everything into D1.

### Phase 2: Efficient review loop
- Generate proposals **just-in-time** when you open “Next” (keeps costs low), OR
- Precompute proposals for the next 10–20 items using a scheduled job (see Cron below).

### Phase 3: Finish & stabilize
- When backlog is empty, switch to continuous mode:
  - webhook ingestion or daily sync
  - always keep the queue small

---

## 8) Scheduling & ingestion (optional but recommended)

### A) Cloudflare Cron Triggers (precompute proposals)
- Run every X minutes:
  - pick next N queued docs
  - generate proposals
  - mark as awaiting approval

This makes the UI feel instant when you sit down to process.

### B) Readwise Webhooks (ingest new Reader docs immediately)
Listen to:
- `reader.any_document.created` to insert into your queue right away.
You can also listen to events like “archived” or “finished” if you want richer behavior.

---

## 9) Reliability (so you don’t lose work)

### Idempotency
- Use Readwise’s dedupe behavior + optional `highlight_url` so repeated commits don’t duplicate.

### Rate limiting + retries
- Handle 429 with exponential backoff.
- Never archive a doc until highlight creation succeeds.

### Safety
- Never delete Reader docs via automation.
- Store “approved payloads” in D1 before calling external APIs so you can retry safely.

---

## 10) Security (single-user)

Minimum viable security:
- A single password (or one-time token) to access the UI.
- Worker secrets for:
  - Readwise access token
  - LLM key (if you use one)

Also validate webhook signatures if you enable webhooks.

---

## 11) Deployment checklist

1) Create Cloudflare Pages project (frontend).
2) Create Cloudflare Worker (backend) and bind:
   - D1 database
   - environment variables + secrets
3) Create D1 DB + run migrations (schema above).
4) Add Pages → Worker routing (`/api/*`).
5) Configure Readwise token in Worker secrets.
6) (Optional) Add Cron trigger.
7) (Optional) Register Readwise webhook endpoint.

---

## 12) LLM “distiller” requirements (human-in-loop friendly)

### Output format (strongly recommended)
Return JSON like:

```json
{
  "highlights": [
    {"text": "...", "confidence": 0.82, "rationale": "..."},
    {"text": "..."}
  ],
  "summary_highlight": {"text": "Summary — ..."}
}
```

### Hard guardrail
Candidates must be **verbatim snippets from the document** (no invented quotes). If the model can’t find enough strong candidates, it should return fewer.

---

## 13) “Archive” behavior (important nuance)

Because the Reader API only documents **save** and **list**, the clean approach to “archiving” is:
- Use `POST /api/v3/save/` with the same `url` you originally saved, and set `location="archive"`.

If a doc’s original URL is awkward (newsletters, emails), fallback to using whatever unique URL you used to save it (store both `source_url` and `reader_url` and try the best match).

---

## 14) References (official docs)
- Reader API (save + list): https://readwise.io/reader_api
- Readwise API (highlight create + rate limits): https://readwise.io/api_deets
- Readwise Webhooks (Reader + Readwise events): https://docs.readwise.io/readwise/docs/webhooks
- Cloudflare Pages Free plan build limits: https://developers.cloudflare.com/pages/platform/limits/
- Cloudflare Workers limits (Free plan requests/day): https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare D1 limits (Free tier DB sizes, etc.): https://developers.cloudflare.com/d1/platform/limits/
- Cloudflare Cron Triggers: https://developers.cloudflare.com/workers/configuration/cron-triggers/
- Cloudflare Worker Secrets: https://developers.cloudflare.com/workers/configuration/secrets/

---

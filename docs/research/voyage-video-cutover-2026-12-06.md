# Voyage sampled-frame production cutover — December 6, 2026

The owner approved sampled frames and removal of active TwelveLabs use, with no Voyage billing change. The API and worker now use direct **Voyage `voyage-multimodal-3.5`**, with 1,024-dimensional vectors in the separate **`video_scene_voyage_mm35`** lane. TwelveLabs client/key wiring was removed from both services, the maintained deployment template and environment getter/example. Its active credential was removed from the laptop project environment, VPS application environment and Dokploy configuration. Existing data, historical client fixtures and protected rollback records remain available; the provider account/key itself was not revoked.

## Ingestion and retrieval

New video ingestion samples frames at 20%, 50% and 80% of each ten-second scene, preserving exact scene boundaries and timestamp navigation. FFmpeg/ffprobe run locally with `file,pipe` protocol restrictions and subprocess timeouts. Remote media downloads require HTTPS with hybrid PQ TLS, except explicitly recognized internal application hosts; redirects are rejected and downloads have a one-GiB streaming limit. Unsupported files/durations and extraction failures return explicit errors.

Embedding batches contain at most two scene sequences, with 35-second pacing between sequential uncached batches in the worker client. Successful scene embeddings are checkpointed atomically beneath the existing asset volume in `.voyage-scene-checkpoints`; keys include content, relative timestamps, representation, model, dimensions and input type. Checkpoints validate the model and finite 1,024-dimensional vectors. A quota failure followed by a client restart reuses completed batches rather than repeating their provider requests. Stored-frame recovery is also batched. There is no TwelveLabs fallback.

The API uses a matching direct Voyage text-query client, and default rank-fusion weights target the new vector lane. Each direct Voyage request requires Bun 1.4.5+, TLS 1.3, `X25519MLKEM768` and normal certificate validation. Recovery detects a missing active vector even when a legacy scene point exists. Updates preserve other named vectors instead of replacing entire existing points.

## Corpus migration

At **05:53:59 UTC**, all **157 original scene points** had fresh Voyage vectors. The migration re-embedded actual stored keyframes; it did not copy the existing `image_dense_voyage_mm35` vectors, whose historical metadata was insufficient to prove compatible provenance.

Historical scenes use **one stored keyframe per existing scene** (`stored_keyframe_v1`). New ingestion uses **three sampled frames per ten-second scene** (`timestamped_frames_v1`). These are compatible inputs to the same Voyage model, but differ in temporal coverage. Each migrated point records the model, dimensions, representation and source-frame checksum. The backfill verified every original named vector and original payload field remained unchanged.

After activation, a fresh inventory at **05:59:12 UTC** found **157 scene points, zero missing/invalid new vectors**, and no additional legacy scenes requiring a delta migration. Existing scene IDs, source URLs, timestamps and SQL records were preserved. Source code retains the legacy vector definition and historical client/test fixtures for rollback; active production services do not call that client.

## Live verification and activation

A synthetic twenty-second video with ten seconds of red followed by ten seconds of blue exercised the actual frame sampler, direct provider, Qdrant writes and text-vector retrieval. It passed at **05:57:23 UTC**:

- Red query: scene at 0 seconds ranked first (0.644 versus 0.375).
- Blue query: scene at 10 seconds ranked first (0.609 versus 0.436).
- Synthetic Qdrant points were removed after verification.

Both running API and worker negotiated **`X25519MLKEM768`** with Voyage in fresh TLS probes. The probe's unauthenticated GET returned HTTP 405 as expected; authenticated embedding/retrieval success is established separately by the synthetic test and corpus backfill. Public frontend/API health endpoints returned HTTP 200, and API, worker, workflows and frontend containers were healthy. No active TwelveLabs environment key remained in any of those containers.

API and worker run `local/msb-api-voyage:20261206` and `local/msb-worker-voyage:20261206`, layered on **today's `local/securitymonitor-*` images**, preserving their OS/package fixes. The pre-change source files in those images matched the repository baseline, apart from the previously prepared Voyage export. Activation verified that all other environment values, bindings, mounts and restart policies were unchanged. Workflows/frontend were not redeployed. Automatic deployment was paused for the controlled publication and restored afterward; CI remained enabled.

Protected runtime/image/environment rollback records and original scene snapshots are retained on the VPS in `/root/voyage-cutover-20261206`. Temporary credential-bearing backfill/QA containers and temporary environment files were removed. No firewall/ACL change, OS reboot, payment method or paid-credit purchase occurred.

## Validation and limits

- **1,920 tests passed**, including missing-active-vector recovery, preservation of existing points and restart after partial quota failure.
- Workspace typechecks and API/worker builds passed; lint passed with existing repository warnings.
- `bun audit`: **zero vulnerabilities**, 718 packages checked. Normal Git hooks were used.
- [Sanitized verification evidence](evidence/voyage-video-cutover-2026-12-06.json).
- [Separate PQ SSH authentication pilot](ssh-pq-authentication-pilot-2026-12-06.md): successful and stopped; production SSH authentication is unchanged.

The account's shared **3 requests/minute and 10,000 tokens/minute** limits remain. Concurrent jobs, API queries and other callers can consume that shared quota; a rate-limited query fails explicitly and long videos process slowly. Sampling can miss short actions, motion and audio semantics. The synthetic color check does not certify representative corpus relevance or motion-search quality. Original vectors and source media are retained for reevaluation/rollback.

The stored **OpenRouter credential's previously verified HTTP 401** remains a separate unresolved issue affecting OpenRouter-dependent generation/image paths and fallback. It was not rotated during this migration, and healthy service endpoints do not establish that integration's health. Slack transport and classical certificate/software-signature chains also remain outside this cutover; this report does not claim whole-system PQ security.

Sources: [Voyage multimodal API](https://docs.voyageai.com/reference/multimodal-embeddings-api), [Voyage model guide](https://docs.voyageai.com/docs/multimodal-embeddings), and the retained real-provider evidence. Context7 was unavailable in this session.

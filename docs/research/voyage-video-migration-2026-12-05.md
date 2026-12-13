# Voyage video migration checkpoint — December 5, 2026

The owner approved replacing TwelveLabs with Voyage, and subsequently said enabling Voyage billing is not possible for now. SSH changes are excluded: the existing session already uses hybrid PQ key exchange. Classical SSH identity signatures are a separate future migration concern; there is no need to replace the current SSH daemon merely to obtain session confidentiality.

## Subsequent cutover

The owner approved sampled frames on December 6. The [completed cutover report](voyage-video-cutover-2026-12-06.md) supersedes the pending activation checkpoint below. The historical provider observations remain unchanged. A separately approved [SSH signature pilot](ssh-pq-authentication-pilot-2026-12-06.md) also passed without changing production SSH.

## December 5 activation status

**Production remains on TwelveLabs. No corpus vectors, SQL scene records, API/worker wiring or credentials were changed.** A direct Voyage client is prepared, regression-tested and independently exercised against the real provider. The pending product choice is whether to replace native video embeddings with embeddings of sampled scene frames under the available free quota. This changes motion-dependent retrieval behavior and must be distinguished from native MP4 support.

The original Voyage replacement authorization remains in effect. A separate sampled-frame choice was requested after the owner ruled out billing; no production cutover is claimed while that choice remains open.

## Provider checks

- A synthetic 14,134-byte MP4 returned HTTP 429. A separate one-second, 64×64 red MP4 also returned HTTP 429. Both connections negotiated `X25519MLKEM768` with normal certificate validation. The account message describes no configured payment method and reduced limits of **3 RPM and 10,000 TPM**. This does **not** establish that billing is mandatory for every request, nor prove a categorical vendor policy prohibiting free video requests.
- A short text query and a small PNG image each returned HTTP 200 with 1,024-dimensional vectors using the existing Voyage credential.
- The actual new client embedded two ordered synthetic frame sequences and their two text queries successfully on the same free account. The observed connection selected **`X25519MLKEM768`**. A red-screen query ranked the red sequence above blue (cosine 0.647 versus 0.398); a blue-screen query ranked blue above red (0.611 versus 0.450). These are narrow synthetic visual checks, not representative motion/corpus quality acceptance.
- The alternative OpenRouter path could not be validated: its configured credential returned **HTTP 401, “User not found”**, both for embeddings and the read-only authentication check. API, worker and workflows share that rejected credential. No key was exported, replaced or printed. This is a separate credential-maintenance issue; local health endpoints do not validate all external credentials.

No payment method was added, no credits purchased, and no repeated high-frequency retry loop was used. The native-video failures are retained alongside the successful image/query/sequence tests in the [sanitized evidence](evidence/voyage-video-migration-2026-12-05.json).

## Prepared client

`VoyageMultimodalClient` calls the direct Voyage multimodal endpoint with the pinned `voyage-multimodal-3.5` model and 1,024 dimensions. It supports one joint document embedding per ordered, timestamped frame sequence, plus matching text-query embeddings.

Every request requires Bun 1.4.5+, HTTPS, TLS 1.3, `X25519MLKEM768` and normal certificate checks. Redirects and connection reuse are disabled; retries never relax the group. Authentication errors fail immediately. Transient failures have bounded retries/backoff; a long `Retry-After` is returned to the caller rather than indefinitely blocking the application. The client refuses malformed dimensions, non-finite coordinates, missing/duplicate response indexes, empty scenes and invalid configuration. Overlong inputs are rejected rather than silently truncated. Provider response bodies and credentials are not copied into error messages.

Nine regressions cover input/query mode, ordering/index integrity, dimensions/finite values, strict transport on retries, authentication, endpoint validation and retry limits. A real-provider synthetic frame/query test supplements mocked-response tests. The client is exported for the remaining integration work, but is not yet wired into production.

## Existing vectors and migration gate

A read-only inventory found **157 scene points**, all with legacy Marengo vectors and a 1,024-dimensional vector in the `image_dense_voyage_mm35` lane. However, their recorded primary keyframe model metadata says **`embed-v4.0`**. Consequently the existing lane name/dimensionality is **not accepted as sufficient proof of Voyage provenance**; no such vector was copied or treated as compatible with the new model. The uncertainty may reflect historical metadata/wiring and does not establish the actual generating model on its own.

Once the frame-based approach is selected, the remaining implementation must:

1. Extract bounded, chronologically ordered scene frames locally, keeping media timestamps and the existing transcript processing.
2. Use a fresh named vector for the new model/representation and register the matching query client. Do not mix these vectors into the 512-dimensional Marengo slot.
3. Backfill from verified source frames, pace requests below the account's shared free quota, and validate count, dimensions, provenance and timestamp navigation. Keep old points/vectors and scene records recoverable.
4. Exercise representative visual retrieval and document the motion/throughput tradeoff before cutover. Preserve the current runtime images, generated Compose settings and old provider configuration for rollback.

The free quota limits throughput and may increase query latency; successful tiny synthetic requests alone do not demonstrate production capacity. A billing-enabled native-video path remains an alternative when available.

Sources: [Voyage multimodal API](https://docs.voyageai.com/reference/multimodal-embeddings-api), [model guide](https://docs.voyageai.com/docs/multimodal-embeddings), [official Python video implementation](https://github.com/voyage-ai/voyageai-python/blob/main/voyageai/video_utils.py), [official input serialization](https://github.com/voyage-ai/voyageai-python/blob/main/voyageai/object/multimodal_embeddings.py), and [OpenRouter model metadata](https://openrouter.ai/api/v1/models/voyageai/voyage-multimodal-3.5/endpoints). Context7 was unavailable; official sources and observed provider results were used.

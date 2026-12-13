# Multi-Modal Knowledge Base Enhancement Plan

> **Goal**: Extend my-second-brain to process and retrieve content across text, images, audio, video, and documents with visual layouts (PDFs, slides) using a unified embedding space.

**Created**: 2025-01-24
**Status**: Planning
**Estimated Phases**: 7 phases

---

## Executive Summary

The current system processes **text-only** content from Readwise Reader. This plan extends it to a **true multi-modal knowledge base** capable of:

1. **Image understanding** - Screenshots, diagrams, infographics, photos
2. **Audio transcription** - Podcasts, voice notes, meeting recordings
3. **Video processing** - YouTube videos, lectures, tutorials with scene-level retrieval
4. **Visual document retrieval** - PDFs with tables/charts, slides, handwritten notes
5. **Cross-modal search** - "Find video clips about X" or "What podcasts discuss Y?"

### Key Architectural Decision: Hybrid Approach

Based on 2025 best practices, we'll use a **hybrid architecture**:

| Modality | Embedding Strategy | Storage |
|----------|-------------------|---------|
| Text | OpenRouter text-embedding-3-large (1536d) | Qdrant `text_dense` |
| Images | CLIP ViT-L/14 (768d) or Cohere Embed v4 | Qdrant `image_dense` |
| Audio | Whisper → text → text embedding | Qdrant `text_dense` (as transcript) |
| Video | Scene detection + keyframes → CLIP/TwelveLabs (1024d) + transcript | Qdrant `video_scene` + `text_dense` |
| Visual Docs | ColPali multi-vector (128d × N patches) | Qdrant `doc_multivector` |

We preserve **modality-specific embeddings** rather than forcing everything into one space, enabling:
- Best-in-class retrieval per modality
- Late fusion for cross-modal queries
- Graceful fallback when a modality fails

---

## Research Summary

### Sources Consulted

**General Multimodal RAG**:
- [IBM: What is Multimodal RAG?](https://www.ibm.com/think/topics/multimodal-rag)
- [Augment Code: 12 Best Practices for Production Multimodal RAG](https://www.augmentcode.com/guides/multimodal-rag-development-12-best-practices-for-production-systems)
- [ImageBind: One Embedding Space To Bind Them All](https://arxiv.org/abs/2305.05665)

**Image & Document Processing**:
- [ColPali: Multi-Modal RAG for Visual Document Retrieval](https://www.decodingai.com/p/the-king-of-multi-modal-rag-colpali)
- [Qdrant: Advanced Retrieval with ColPali](https://qdrant.tech/blog/qdrant-colpali/)
- [Cohere: Embed v4 Multimodal Embeddings](https://docs.cohere.com/docs/multimodal-embeddings)

**Audio Processing**:
- [Ragie: How We Built Multimodal RAG for Audio and Video](https://www.ragie.ai/blog/how-we-built-multimodal-rag-for-audio-and-video)
- [Haystack: Multilingual RAG on a Podcast](https://haystack.deepset.ai/cookbook/multilingual_rag_podcast)

**Video Processing**:
- [NVIDIA: Multimodal RAG for Video and Audio](https://developer.nvidia.com/blog/an-easy-introduction-to-multimodal-retrieval-augmented-generation-for-video-and-audio/)
- [Multi-RAG: Multimodal RAG for Adaptive Video Understanding (2025)](https://arxiv.org/abs/2505.23990)
- [SceneRAG: Scene-level Retrieval for Video Understanding](https://arxiv.org/html/2506.07600)
- [TwelveLabs: Building Semantic Video Search with Qdrant](https://www.twelvelabs.io/blog/twelve-labs-and-qdrant)
- [Mixpeek: Semantic Video Chunking with Scene Detection](https://mixpeek.com/blog/dynamic-video-chunking-scene-detection/)

### Key Insights

1. **ColPali is the state-of-the-art** for visual document retrieval (PDFs, slides). It processes document pages as images, generating multi-vector embeddings that capture layout, tables, and figures. 20x faster than OCR pipelines.

2. **Cohere Embed v4** (April 2025) natively handles text + images in a unified space with 128k context, Matryoshka dimensions, and 100+ language support.

3. **faster-whisper with large-v3-turbo** is the production standard for audio transcription—4x faster than vanilla Whisper with identical accuracy.

4. **Joint embeddings prevent "retrieval drift"**—modalities in separate vector spaces lose semantic coherence. CLIP/ImageBind provide cross-modal alignment.

5. **Document structure preservation is critical**—tables separated from captions, figures disconnected from context destroys retrieval quality.

6. **Scene-based video chunking** (SceneRAG) outperforms fixed-length chunking. Videos should be segmented at narrative boundaries using LLM-based scene detection that fuses vision, audio, and subtitle cues.

7. **Dual-stream video processing** is standard: visual stream (keyframes, scene embeddings) + audio stream (transcription) processed in parallel, then fused for retrieval.

8. **TwelveLabs Marengo** provides unified 1024d video embeddings that capture visual, audio, and textual content simultaneously—simplest approach for video-native search.

---

## Architecture Overview

```
┌───────────────────────────────────────────────────────────────────────────────────┐
│                              INGESTION PIPELINE                                    │
├───────────────────────────────────────────────────────────────────────────────────┤
│                                                                                    │
│  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌─────────┐                 │
│  │ Images  │  │  Audio  │  │  Video  │  │  PDFs/  │  │  Text   │                 │
│  │  (new)  │  │  (new)  │  │  (new)  │  │ Slides  │  │(exists) │                 │
│  └────┬────┘  └────┬────┘  └────┬────┘  └────┬────┘  └────┬────┘                 │
│       │            │            │            │            │                       │
│       ▼            ▼            ▼            ▼            ▼                       │
│  ┌────────┐  ┌─────────┐  ┌─────────────────────┐  ┌────────┐  ┌─────────┐       │
│  │  CLIP  │  │ Whisper │  │   VIDEO PIPELINE    │  │ColPali │  │OpenRouter│      │
│  │ Embed  │  │Transcr. │  │ ┌─────┐  ┌───────┐ │  │ Embed  │  │  Embed  │       │
│  └────┬───┘  └────┬────┘  │ │Scene│  │Whisper│ │  └────┬───┘  └────┬────┘       │
│       │           │       │ │Detect│  │ ASR  │ │       │           │            │
│       │           │       │ └──┬──┘  └───┬───┘ │       │           │            │
│       │           │       │    │  ┌──────┘     │       │           │            │
│       │           │       │    ▼  ▼            │       │           │            │
│       │           │       │ ┌──────────┐       │       │           │            │
│       │           │       │ │Keyframes │       │       │           │            │
│       │           │       │ │ + CLIP/  │       │       │           │            │
│       │           │       │ │TwelveLabs│       │       │           │            │
│       │           │       │ └────┬─────┘       │       │           │            │
│       │           │       └──────┼─────────────┘       │           │            │
│       │           │              │                     │           │            │
│       ▼           ▼              ▼                     ▼           ▼            │
│  ┌────────────────────────────────────────────────────────────────────────┐     │
│  │                         QDRANT (Multi-Vector)                          │     │
│  │  ┌──────────┬──────────┬──────────┬──────────┬──────────┐             │     │
│  │  │text_dense│img_dense │video_scene│doc_multi │transcript│             │     │
│  │  │ (1536d)  │  (768d)  │ (1024d)  │(128d × N)│  (1536d) │             │     │
│  │  └──────────┴──────────┴──────────┴──────────┴──────────┘             │     │
│  └────────────────────────────────────────────────────────────────────────┘     │
│                                                                                  │
└──────────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│                           RETRIEVAL PIPELINE                                 │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  User Query: "Show me diagrams about neural network architectures"          │
│       │                                                                      │
│       ▼                                                                      │
│  ┌──────────────────────────────────────────────────────────────────────┐   │
│  │                    QUERY UNDERSTANDING                                │   │
│  │  • Detect query modality intent (text? image? audio? mixed?)         │   │
│  │  • Generate text embedding + optional CLIP embedding                  │   │
│  │  • Expand query with Neo4j concept graph                             │   │
│  └──────────────────────────────────────────────────────────────────────┘   │
│       │                                                                      │
│       ▼                                                                      │
│  ┌──────────────────────────────────────────────────────────────────────┐   │
│  │                    MULTI-VECTOR SEARCH                                │   │
│  │  • Search text_dense for text matches                                 │   │
│  │  • Search image_dense for visual matches (if query has visual intent)│   │
│  │  • Search video_scene for video clips with temporal context          │   │
│  │  • Search doc_multivector for document pages                         │   │
│  │  • Search transcript for audio/video spoken content                  │   │
│  └──────────────────────────────────────────────────────────────────────┘   │
│       │                                                                      │
│       ▼                                                                      │
│  ┌──────────────────────────────────────────────────────────────────────┐   │
│  │                    FUSION & RERANKING                                 │   │
│  │  • Reciprocal Rank Fusion (RRF) across modalities                    │   │
│  │  • Cohere Rerank v3.5 for text results                               │   │
│  │  • ColPali late interaction for document results                     │   │
│  └──────────────────────────────────────────────────────────────────────┘   │
│       │                                                                      │
│       ▼                                                                      │
│  ┌──────────────────────────────────────────────────────────────────────┐   │
│  │                    RESPONSE GENERATION                                │   │
│  │  • Multimodal LLM (GPT-4V / Claude Vision) for synthesis             │   │
│  │  • Return text + images + audio clips + document pages               │   │
│  └──────────────────────────────────────────────────────────────────────┘   │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Technology Selection

### Embedding Models

| Modality | Model | Dimensions | Provider | Cost |
|----------|-------|------------|----------|------|
| **Text** | text-embedding-3-large | 1536 | OpenRouter | $0.13/1M tokens |
| **Images** | CLIP ViT-L/14 | 768 | Local (Hugging Face) | Free (self-hosted) |
| **Video (Option A)** | TwelveLabs Marengo 2.7 | 1024 | TwelveLabs API | $0.05/min indexed |
| **Video (Option B)** | CLIP per keyframe + scene detect | 768 | Local | Free (self-hosted) |
| **Visual Docs** | ColPali (ColQwen2.5) | 128 × N | Local (Hugging Face) | Free (self-hosted) |
| **Audio→Text** | faster-whisper large-v3-turbo | N/A | Local | Free (self-hosted) |

**Alternatives**:
- **Cohere Embed v4**: Unified text+image embeddings (simpler but $0.10/1K images)
- **TwelveLabs**: Best-in-class video understanding, unified video/audio/text embeddings

### Vision LLM for Synthesis

| Model | Provider | Use Case |
|-------|----------|----------|
| GPT-4o | OpenRouter | Image understanding, visual Q&A |
| Claude 3.5 Sonnet | OpenRouter | Document analysis, complex reasoning |
| Qwen2-VL-72B | OpenRouter | Cost-effective visual understanding |

### Storage

| Component | Current | Multi-Modal Extension |
|-----------|---------|----------------------|
| Vectors | Qdrant (single collection) | Qdrant (named vectors per modality) |
| Media Files | None | Cloudflare R2 / Local MinIO |
| Metadata | Postgres | Postgres (extended schema) |
| Graph | Neo4j | Neo4j (new node types: Image, Audio, Video, VideoScene, VisualDoc) |

---

## Data Model Extensions

### New Domain Entities

```typescript
// packages/domain/src/entities/media.ts

/** Media types supported by the system */
export const MediaType = {
  Image: "image",
  Audio: "audio",
  Video: "video",
  VisualDocument: "visual_document",
} as const;

export type MediaType = (typeof MediaType)[keyof typeof MediaType];

/** Image entity */
export interface ImageMedia {
  readonly id: ImageId;
  readonly docId: DocId | null;      // Optional link to parent document
  readonly sourceUrl: string;
  readonly storageKey: string;        // R2/MinIO key
  readonly mimeType: string;
  readonly width: number;
  readonly height: number;
  readonly caption: string | null;    // AI-generated or user-provided
  readonly ocrText: string | null;    // Extracted text (for screenshots)
  readonly embedding: number[] | null;
  readonly createdAt: Date;
}

/** Audio entity */
export interface AudioMedia {
  readonly id: AudioId;
  readonly docId: DocId | null;
  readonly sourceUrl: string;
  readonly storageKey: string;
  readonly mimeType: string;
  readonly durationSeconds: number;
  readonly transcript: string | null;
  readonly speakerDiarization: SpeakerSegment[] | null;
  readonly createdAt: Date;
}

/** Speaker segment for diarization */
export interface SpeakerSegment {
  readonly speaker: string;
  readonly startTime: number;
  readonly endTime: number;
  readonly text: string;
}

/** Video entity */
export interface VideoMedia {
  readonly id: VideoId;
  readonly docId: DocId | null;
  readonly sourceUrl: string;           // YouTube URL, file path, etc.
  readonly storageKey: string | null;   // R2/MinIO key (if downloaded)
  readonly mimeType: string;
  readonly durationSeconds: number;
  readonly title: string;
  readonly description: string | null;
  readonly thumbnailKey: string | null;
  readonly transcript: string | null;   // Full video transcript
  readonly createdAt: Date;
}

/** Video scene (semantic segment within a video) */
export interface VideoScene {
  readonly id: SceneId;
  readonly videoId: VideoId;
  readonly sceneIndex: number;
  readonly startTime: number;           // Seconds
  readonly endTime: number;
  readonly keyframeKeys: string[];      // R2/MinIO keys for keyframe images
  readonly transcript: string;          // Scene-level transcript
  readonly summary: string | null;      // AI-generated scene summary
  readonly embedding: number[] | null;  // Scene embedding (1024d TwelveLabs or 768d CLIP)
  readonly createdAt: Date;
}

/** Visual document page (PDF page, slide) */
export interface VisualDocPage {
  readonly id: PageId;
  readonly docId: DocId;
  readonly pageNumber: number;
  readonly imageKey: string;          // Rendered page as image
  readonly extractedText: string;     // OCR fallback
  readonly embedding: number[][];     // ColPali multi-vector
  readonly createdAt: Date;
}
```

### Postgres Schema Extensions

```sql
-- New tables for multi-modal content

CREATE TABLE images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_id UUID REFERENCES documents(id),
  source_url TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  caption TEXT,
  ocr_text TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE audio_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_id UUID REFERENCES documents(id),
  source_url TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL,
  transcript TEXT,
  speaker_diarization JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE videos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_id UUID REFERENCES documents(id),
  source_url TEXT NOT NULL,
  storage_key TEXT,
  mime_type TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  thumbnail_key TEXT,
  transcript TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE video_scenes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id UUID NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  scene_index INTEGER NOT NULL,
  start_time FLOAT NOT NULL,
  end_time FLOAT NOT NULL,
  keyframe_keys JSONB NOT NULL DEFAULT '[]',
  transcript TEXT NOT NULL,
  summary TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(video_id, scene_index)
);

CREATE TABLE visual_doc_pages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_id UUID NOT NULL REFERENCES documents(id),
  page_number INTEGER NOT NULL,
  image_key TEXT NOT NULL,
  extracted_text TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(doc_id, page_number)
);

-- Extend documents table
ALTER TABLE documents ADD COLUMN has_images BOOLEAN DEFAULT FALSE;
ALTER TABLE documents ADD COLUMN has_audio BOOLEAN DEFAULT FALSE;
ALTER TABLE documents ADD COLUMN has_video BOOLEAN DEFAULT FALSE;
ALTER TABLE documents ADD COLUMN is_visual_document BOOLEAN DEFAULT FALSE;
```

### Qdrant Collection Schema

```typescript
// Named vectors for multi-modal storage
const multiModalSchema = {
  vectors: {
    text_dense: { size: 1536, distance: "Cosine" },
    image_dense: { size: 768, distance: "Cosine" },
    video_scene: { size: 1024, distance: "Cosine" },  // TwelveLabs or aggregated CLIP
    doc_multivector: {
      size: 128,
      distance: "Cosine",
      multivector_config: { comparator: "max_sim" }
    },
  },
  sparse_vectors: {
    text_sparse: {},  // BM25
  },
};
```

### Neo4j Schema Extensions

```cypher
// New node types
CREATE CONSTRAINT image_id IF NOT EXISTS FOR (i:Image) REQUIRE i.id IS UNIQUE;
CREATE CONSTRAINT audio_id IF NOT EXISTS FOR (a:Audio) REQUIRE a.id IS UNIQUE;
CREATE CONSTRAINT video_id IF NOT EXISTS FOR (v:Video) REQUIRE v.id IS UNIQUE;
CREATE CONSTRAINT scene_id IF NOT EXISTS FOR (s:VideoScene) REQUIRE s.id IS UNIQUE;
CREATE CONSTRAINT page_id IF NOT EXISTS FOR (p:VisualDocPage) REQUIRE p.id IS UNIQUE;

// New relationships
// (Document)-[:HAS_IMAGE]->(Image)
// (Document)-[:HAS_AUDIO]->(Audio)
// (Document)-[:HAS_VIDEO]->(Video)
// (Video)-[:HAS_SCENE]->(VideoScene)
// (Document)-[:HAS_PAGE]->(VisualDocPage)
// (Image)-[:DEPICTS]->(Concept)
// (Audio)-[:MENTIONS]->(Concept)
// (VideoScene)-[:SHOWS]->(Concept)
// (VideoScene)-[:MENTIONS]->(Concept)
// (VisualDocPage)-[:CONTAINS]->(Concept)
```

---

## Implementation Phases

### Phase 6: Multi-Modal Foundation (Infrastructure)

**Goal**: Set up storage, embedding services, and schema extensions.

| Task | Description | Complexity |
|------|-------------|------------|
| 6.1.1 | Add R2/MinIO client for media storage | Medium |
| 6.1.2 | Extend Postgres schema with media tables | Low |
| 6.1.3 | Configure Qdrant multi-vector collection | Medium |
| 6.1.4 | Extend Neo4j schema with media nodes | Low |
| 6.1.5 | Add domain entities for Image, Audio, VisualDoc | Low |
| 6.1.6 | Create MediaRepository interfaces | Medium |

**Dependencies**: None (builds on existing infrastructure)

---

### Phase 7: Image Processing Pipeline

**Goal**: Ingest, embed, and retrieve images.

| Task | Description | Complexity |
|------|-------------|------------|
| 7.1.1 | Implement CLIP embedding client (Hugging Face Inference) | Medium |
| 7.1.2 | Create ImageIngestUseCase (download, store, embed) | Medium |
| 7.1.3 | Add OCR extraction for screenshots (Tesseract or Vision LLM) | Medium |
| 7.1.4 | Implement image captioning via GPT-4V | Medium |
| 7.1.5 | Extend query use case for image search | Medium |
| 7.1.6 | Add web UI image ingest and image search flows | Low |
| 7.1.7 | Integration tests for image pipeline | Medium |

**New Clients**:
- `packages/clients/src/clip/clip-client.ts` - CLIP embeddings
- `packages/clients/src/vision/vision-client.ts` - GPT-4V wrapper
- `packages/clients/src/r2/r2-client.ts` - Object storage

---

### Phase 8: Audio Processing Pipeline

**Goal**: Transcribe audio and make it searchable.

| Task | Description | Complexity |
|------|-------------|------------|
| 8.1.1 | Set up faster-whisper service (Docker container) | Medium |
| 8.1.2 | Implement WhisperClient with diarization support | Medium |
| 8.1.3 | Create AudioIngestUseCase (download, transcribe, chunk, embed) | High |
| 8.1.4 | Handle long audio with parallel chunking (Modal-style) | High |
| 8.1.5 | Extend query use case for transcript search | Medium |
| 8.1.6 | Add web UI audio ingest and transcript search flows | Low |
| 8.1.7 | Integration tests for audio pipeline | Medium |

**New Services**:
- `infra/whisper/` - Docker container for faster-whisper
- `packages/clients/src/whisper/whisper-client.ts` - Transcription client

---

### Phase 9: Video Processing Pipeline

**Goal**: Process videos with scene-level semantic search.

| Task | Description | Complexity |
|------|-------------|------------|
| 9.1.1 | Implement video download client (yt-dlp for YouTube) | Medium |
| 9.1.2 | Implement scene detection (SceneRAG-style with LLM) | High |
| 9.1.3 | Implement keyframe extraction (ffmpeg + information-based sampling) | Medium |
| 9.1.4 | Create VideoIngestUseCase (download, scene detect, transcribe, embed) | High |
| 9.1.5 | Implement video embedding (Option A: TwelveLabs OR Option B: CLIP per scene) | High |
| 9.1.6 | Store scenes with temporal metadata (start/end timestamps) | Medium |
| 9.1.7 | Extend query use case for video scene search | Medium |
| 9.1.8 | Add web UI video ingest and timestamp-aware search flows | Medium |
| 9.1.9 | Integration tests for video pipeline | Medium |

**Video Processing Approaches**:

**Option A: TwelveLabs (Recommended for Quality)**
- Use TwelveLabs Marengo 2.7 for unified video embeddings
- Single API call handles visual + audio + text
- Cost: ~$0.05/min indexed
- Best accuracy, simplest implementation

**Option B: Self-Hosted (Recommended for Cost)**
- Scene detection: PySceneDetect or LLM-based (SceneRAG)
- Keyframes: ffmpeg with entropy-based selection
- Embeddings: CLIP per keyframe, aggregated per scene
- Transcription: Reuse Whisper from Phase 8
- Cost: Free (self-hosted), more complex

**New Clients**:
- `packages/clients/src/video/video-client.ts` - Video download (yt-dlp wrapper)
- `packages/clients/src/video/scene-detector.ts` - Scene boundary detection
- `packages/clients/src/twelvelabs/twelvelabs-client.ts` - TwelveLabs API (Option A)

**Dependencies**: Phase 8 (reuses Whisper for transcription)

---

### Phase 10: Visual Document Processing (ColPali)

**Goal**: Process PDFs/slides with layout-aware retrieval.

| Task | Description | Complexity |
|------|-------------|------------|
| 10.1.1 | Set up ColPali service (Docker container with GPU) | High |
| 10.1.2 | Implement ColPaliClient for multi-vector embeddings | High |
| 10.1.3 | Create VisualDocIngestUseCase (render pages, embed) | High |
| 10.1.4 | Implement late-interaction reranking for ColPali | High |
| 10.1.5 | Extend query use case for document page retrieval | Medium |
| 10.1.6 | Add web UI PDF/document ingest and document search flows | Low |
| 10.1.7 | Integration tests for visual doc pipeline | Medium |

**GPU Requirement**: ColPali requires GPU. Options:
- IONOS GPU VPS upgrade
- Modal.com serverless GPU
- Replicate API

---

### Phase 11: Cross-Modal Search & Fusion

**Goal**: Unified search across all modalities with intelligent fusion.

| Task | Description | Complexity |
|------|-------------|------------|
| 11.1.1 | Implement query intent detection (which modalities to search) | Medium |
| 11.1.2 | Implement Reciprocal Rank Fusion (RRF) | Medium |
| 11.1.3 | Add cross-modal expansion via Neo4j graph | High |
| 11.1.4 | Implement multimodal answer synthesis (Vision LLM) | High |
| 11.1.5 | Extend /ask to return mixed results (text + images + video clips + pages) | Medium |
| 11.1.6 | Add /explore command for visual graph navigation | Medium |
| 11.1.7 | Performance optimization and caching | Medium |

---

### Phase 12: Integration & Polish

**Goal**: Production hardening, monitoring, and UX polish.

| Task | Description | Complexity |
|------|-------------|------------|
| 12.1.1 | Add media processing to observability (OpenTelemetry spans) | Low |
| 12.1.2 | Implement cost tracking for Vision LLM / GPU / TwelveLabs usage | Medium |
| 12.1.3 | Add batch processing for bulk media import | Medium |
| 12.1.4 | Web UI image/audio/video previews | Medium |
| 12.1.5 | Documentation and user guide | Low |
| 12.1.6 | Load testing for multi-modal queries | Medium |
| 12.1.7 | LLM evaluation harness for multimodal QA | High |

---

## Cost Estimates

### One-Time Setup

| Item | Cost |
|------|------|
| GPU VPS for ColPali (4 GPU hours for initial indexing) | ~$10 |
| R2 storage setup | Free |

### Monthly Operating Costs (1000 items/month)

**Option A: TwelveLabs for Video**

| Service | Usage | Cost |
|---------|-------|------|
| OpenRouter text embeddings | ~500K tokens | ~$0.07 |
| OpenRouter GPT-4V (captioning) | ~200 images × $0.01 | ~$2.00 |
| TwelveLabs video indexing | ~50 videos × 10 min avg × $0.05 | ~$25.00 |
| Cohere Rerank | ~5000 queries | ~$0.50 |
| R2 Storage (50GB with video) | 50GB | ~$0.75 |
| GPU (ColPali processing) | ~10 hours/month | ~$5-10 |
| **Total (with TwelveLabs)** | | **~$33-38/month** |

**Option B: Self-Hosted Video Processing**

| Service | Usage | Cost |
|---------|-------|------|
| OpenRouter text embeddings | ~500K tokens | ~$0.07 |
| OpenRouter GPT-4V (captioning + scene summaries) | ~300 calls × $0.01 | ~$3.00 |
| Cohere Rerank | ~5000 queries | ~$0.50 |
| R2 Storage (50GB with video) | 50GB | ~$0.75 |
| GPU (ColPali + video processing) | ~15 hours/month | ~$7-15 |
| **Total (self-hosted)** | | **~$11-19/month** |

---

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| ColPali GPU cost overrun | Medium | Medium | Use serverless GPU (Modal), cache embeddings aggressively |
| Whisper transcription quality | Low | Medium | Use large-v3-turbo model, add manual correction workflow |
| Cross-modal retrieval drift | Medium | High | Use Cohere Embed v4 unified space as fallback |
| Storage costs for video | Medium | Medium | Implement retention policies, store only keyframes not full video |
| Video processing latency | Medium | Medium | Process videos asynchronously, show progress in the web UI |
| TwelveLabs API costs | Medium | Medium | Set monthly budget caps, offer self-hosted fallback |
| Scene detection accuracy | Medium | Low | Allow manual scene boundary adjustment, use multiple detection methods |
| Latency for multimodal queries | Medium | Medium | Pre-compute popular queries, optimize fusion |

---

## Success Metrics

| Metric | Target |
|--------|--------|
| Image retrieval precision@10 | > 80% |
| Audio transcription WER | < 10% |
| Video scene retrieval MRR | > 0.65 |
| Video timestamp accuracy | ±5 seconds |
| Visual doc retrieval MRR | > 0.7 |
| Cross-modal query latency (p95) | < 3s |
| User satisfaction (web UI feedback) | > 4/5 |

---

## Decision Points for User

Before proceeding, please confirm:

1. **GPU Strategy**:
   - [ ] Upgrade IONOS VPS to GPU tier (~$50-100/month)
   - [ ] Use serverless GPU (Modal.com, Replicate) - pay-per-use
   - [ ] Skip ColPali (Phase 10), use text extraction only for PDFs

2. **Image Embedding Model**:
   - [ ] CLIP (local, free) + text-embedding-3-large (separate spaces)
   - [ ] Cohere Embed v4 (unified space, $0.10/1K images)
   - [ ] Both (CLIP local, Cohere as backup)

3. **Video Processing Strategy**:
   - [ ] TwelveLabs API (best quality, ~$0.05/min, simplest) - Recommended
   - [ ] Self-hosted (CLIP + scene detection + Whisper, free but complex)
   - [ ] Skip video (defer Phase 9 to later)

4. **Media Storage**:
   - [ ] Cloudflare R2 (cheap, globally distributed)
   - [ ] Local MinIO on VPS (simplest, no egress costs)
   - [ ] Both (local primary, R2 backup)

5. **Audio Priority**:
   - [ ] High (podcasts are a major source)
   - [ ] Medium (occasional voice notes)
   - [ ] Low (defer audio to later phase)

6. **Video Priority**:
   - [ ] High (YouTube videos, lectures are important)
   - [ ] Medium (occasional video content)
   - [ ] Low (defer video to later phase)

---

## Next Steps

1. User approves architecture decisions above (6 decision points)
2. Create implementation tickets for Phase 6 with subtasks
3. Begin implementation with Phase 6.1 (infrastructure)

## Phase Summary

| Phase | Name | Key Deliverable |
|-------|------|-----------------|
| 6 | Multi-Modal Foundation | Storage, schemas, clients |
| 7 | Image Pipeline | CLIP embeddings, captioning, OCR |
| 8 | Audio Pipeline | Whisper transcription, diarization |
| 9 | Video Pipeline | Scene detection, temporal search |
| 10 | Visual Docs | ColPali for PDFs/slides |
| 11 | Cross-Modal Fusion | Unified search, RRF, Vision LLM |
| 12 | Integration & Polish | Monitoring, batch processing, docs |

---

## Appendix: Alternative Approaches Considered

### Approach A: Unified Embedding Space (ImageBind)

**Pros**: Single vector space for all modalities, natural cross-modal search
**Cons**: Lower quality per modality, requires fine-tuning, complex to deploy
**Decision**: Rejected for now; modality-specific embeddings provide better quality

### Approach B: Text-Only with Descriptions

**Pros**: Simplest, uses existing infrastructure
**Cons**: Loses visual information, poor for diagrams/charts
**Decision**: Rejected; defeats the purpose of multi-modal

### Approach C: External Service (Ragie, Vectara)

**Pros**: Managed, no infrastructure overhead
**Cons**: Vendor lock-in, cost at scale, less control
**Decision**: Rejected; prefer self-hosted for data sovereignty

---

*This plan follows the AI-ready modularization principles from the technical spec. Each phase has clear boundaries, contracts, and rollback strategies.*

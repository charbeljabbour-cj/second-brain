# my-second-brain

my-second-brain is a personal knowledge system that turns collected technical material into searchable knowledge, distilled understanding, reusable ideas, and eventually publishable content.

## Language

**Creator Engine**:
The product layer that turns the knowledge base into planned, drafted, reviewed, and tracked content ideas and artifacts. It is the core content-creation layer and precedes platform-level publishing automation.
_Avoid_: Publishing System when referring to idea mining, drafting, content memory, or editorial planning.

**Publishing System**:
The later product layer that schedules, integrates, auto-posts, and manages social-platform operations for approved content. It is downstream of the Creator Engine and should not be treated as the first creator workflow milestone.
_Avoid_: Creator Engine when referring specifically to scheduling, platform integrations, auto-posting, or social ops.

**Knowledge Synthesis Layer**:
The product layer that turns collected technical material into distilled, structured, reusable knowledge that can be read, reviewed, searched, and learned from before it is used for content creation.
_Avoid_: Creator Engine when referring to learning, reading, reviewing, or consuming distilled knowledge.

**Knowledge Atlas**:
The web-app surface for browsing distilled knowledge as readable topic pages, source-backed summaries, related concepts, citations, backlinks, and optional Markdown or HTML exports.
_Avoid_: Document Library, Knowledge Graph, or Ask My Brain when referring to the primary reading and synthesis surface.

**Full Vision Plan**:
The complete staged build plan from the current system to the finished knowledge, creator, and publishing vision. It is organized into Knowledge Synthesis Layer, Creator Engine, and Publishing System horizons; those horizons are sequencing checkpoints, not reduced-scope MVPs.
_Avoid_: MVP, prototype, or proof of concept when referring to the intended plan.

**Corpus Coverage**:
The state of having ingested the available material from the owner's sources while explicitly knowing which sources are complete, partial, or missing expected context. Partial sources can still be useful, but their gaps must remain visible.
_Avoid_: Complete corpus when the system only has selected highlights, snippets, or partial transcripts.

**Source Profile**:
The system's record of what a source is, where it came from, how complete it is, what content is available, what is missing, and how trustworthy it is for synthesis. A Source Profile guides what the system is allowed to claim, synthesize, or defer.
_Avoid_: Document metadata when referring to source completeness, source gaps, or synthesis trust.

**Gap Queue**:
The automation-capable backlog of missing source-context tasks produced by Source Profiles. A Gap Queue item may be resolved automatically when source access and credentials allow, or left for manual action when the system cannot legally or technically retrieve the missing material.
_Avoid_: Todo list when referring to source-completion, transcript-acquisition, or enrichment backlogs.

**Topic Page**:
The primary Knowledge Atlas unit for answering what the owner knows about a subject. A Topic Page contains synthesized knowledge, source-backed claims, evidence, related concepts, open questions, and links back to sources.
_Avoid_: Document page or graph node when referring to the synthesized subject-level reading surface.

**Source Page**:
The Knowledge Atlas page for an original source such as a book, article, podcast, video, uploaded document, or Reader item. A Source Page shows the source's Source Profile, extracted material, completeness gaps, and related Topic Pages.
_Avoid_: Topic Page when referring to an original upstream source.

**Claim**:
A specific statement on a Topic Page that the system believes is supported by the corpus. A Claim must link to evidence and preserve confidence, provenance, source-coverage context, and trust state.
_Avoid_: Summary bullet when the statement needs evidence, reuse, or content-generation traceability.

**Evidence**:
A source-backed excerpt, chunk, highlight, transcript segment, image description, table, figure, or document passage that supports one or more Claims. Evidence preserves source identity, location, modality, extraction method, and confidence.
_Avoid_: Citation when referring to reusable source material that can support multiple Claims or content artifacts.

**Topic**:
A subject the system can synthesize knowledge about, such as AI agents, retrieval, software architecture, LLM evaluation, or developer tooling. Topics are the conceptual anchors behind Topic Pages.
_Avoid_: Tag when referring to a synthesized subject with Claims, Evidence, relationships, and reading surfaces.

**Frozen Topic**:
A system-selected superset Topic that acts as a stable anchor for semantically close observed labels.
The ingestion and Topic Page pipeline uses a structured LLM decision to freeze broad, evidence-backed labels automatically; phrase-like variants remain separate observed Topics linked as narrower, close-match, or related.
_Avoid_: Manual tag when referring to automatic Topic Registry curation.

**Source**:
An original upstream item such as a book, article, podcast, video, uploaded document, Reader item, or Readwise highlight collection. Sources provide the raw material from which Evidence and Claims are derived.
_Avoid_: Topic when referring to original material rather than a synthesized subject.

**Example**:
A concrete case, tool, story, pattern, implementation detail, or scenario that illustrates a Claim. Examples make synthesized knowledge easier to understand and easier to reuse in content.
_Avoid_: Evidence when the item illustrates a Claim but is not itself the supporting source excerpt.

**Open Question**:
A question raised by the corpus that is not yet answered well enough by available Evidence. Open Questions guide future reading, gap filling, and synthesis work.
_Avoid_: Gap Queue item when the issue is conceptual uncertainty rather than missing source context.

**Tension**:
A disagreement, trade-off, contradiction, or competing framing between Sources, Claims, or Topics. Tensions help the system preserve nuance instead of flattening the corpus into a single summary.
_Avoid_: Error when the conflict reflects meaningful disagreement or trade-off rather than bad data.

**High-Value Topic**:
A Topic that should receive continuous synthesis because it has source density, user interest, freshness, creator relevance, or strategic pinning.
_Avoid_: Important tag when referring to an automation priority for Topic Page generation and refresh.

**Content Idea**:
A reusable editorial unit derived from synthesized knowledge. A Content Idea can become a social post, thread, article, talk, training section, presentation sequence, or series item. It carries target audience, tone, angle type, format intent, source grounding, and review requirements before drafting.
_Avoid_: Post when referring to an idea before it has been shaped for a specific platform or format.

**Content Draft**:
A concrete written or structured artifact produced from a Content Idea for a specific platform, format, audience, or occasion. Multiple Content Drafts may come from the same Content Idea. Drafts preserve audience, tone, angle type, target length, source grounding, and review requirements.
_Avoid_: Content Idea when referring to platform-specific wording, article prose, talk outlines, or presentation structure.

**Angle**:
The editorial framing of a Content Idea for a specific audience, purpose, tone, or format. Angles let the system distinguish repetition from continuation, adaptation, or deliberate reframing.
_Avoid_: Topic when referring to how an idea is framed rather than what subject it covers.

**Content Memory**:
The Creator Engine's active record of Content Ideas, Angles, Content Drafts, published artifacts, reused Claims, reused Evidence, platform variants, series relationships, and performance history. Content Memory constrains planning and drafting so the system can avoid accidental repetition and support deliberate continuation.
_Avoid_: Archive when referring to active reuse, non-repetition, or planning behavior.

**Content Series**:
A structured sequence of related Content Ideas and Content Drafts with a thesis, intended arc, target audience, platform mix, covered Claims, upcoming Claims, and performance history.
_Avoid_: Tag when referring to planned continuity between content pieces.

**Content Calendar**:
The planning surface for Content Ideas, Content Drafts, Angles, Content Series, target platforms, planned dates, reuse checks, and draft status. It begins as Creator Engine editorial planning and later connects to Publishing System scheduling.
_Avoid_: Scheduler when referring to editorial planning before platform auto-posting is involved.

**Performance Feedback**:
Observed response to published content, including engagement, comments, saves, replies, qualitative notes, and whether the piece achieved its intended purpose. Performance Feedback starts as manual or imported Creator Engine input and later becomes automated through the Publishing System.
_Avoid_: Analytics when referring to both quantitative metrics and qualitative learning signals.

**Trend Awareness**:
The system's ability to detect external topic momentum in relevant domains and map it back to the owner's existing Topics, Claims, Evidence, or Open Questions before using it for content planning. Trends that do not yet map to owned knowledge should become learning or research inputs, not immediate content.
_Avoid_: Trend chasing when referring to source-grounded platform awareness.

**Research Radar**:
The workflow for detecting relevant external trends in domains such as AI, software development, IT, cybersecurity, digital transformation, and related technology areas, then surfacing them as learning opportunities, research tasks, or Gap Queue items when they are not yet supported by owned knowledge.
_Avoid_: Trend Awareness when referring to new-topic discovery rather than content planning from existing knowledge.

**Publishing Approval**:
The explicit approval state required before the Publishing System may post a Content Draft to an external platform. Publishing Approval is separate from draft generation, scheduling assistance, and internal review.
_Avoid_: Scheduled when referring to content that is planned but not yet approved for external posting.

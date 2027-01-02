# Server conversations

The copy of each member's conversations with their agents, as the organization's server keeps it: one way, from each device, its content read by the member who sent it and by no one else (ADR-0289), and only its figures shown in the organization's **Insights**, under the **Storage policy** of the organization (ADR-0112, ADR-0194), in the same **Blob store** as the documents, under **Blob keys** of its own (ADR-0101, ADR-0199). `AppendConversationChunkCommand` carries it, each blob put between two transactions (ADR-0341), `ChunkDomainService` holds its rules, `ListOwnConversationCopiesQuery` and `ReadOwnConversationChunkQuery` read it back for its member, a copy of anyone else answering as one that does not exist, its **Side files** come through the same append and the same read, listed by `ListOwnSideFilesQuery` (ADR-0356), and `DeleteConversationCopiesCommand` carries a **Copy deletion** (ADR-0267). A chunk sent again after a **Prune** is answered as stored and restores nothing: only a new copy brings the content back (ADR-0354).

## Language

**Conversation copy**:
What the server keeps of one member's conversation file: its chunks from the first byte, which put end to end give the file back, a rewritten file starting a new copy; once pruned, it keeps its counters but has lost its first chunks, or all of them. Not the **Conversation copy** of the session module, which the host keeps on the device to resume a session.
_Avoid_: transcript, backup, upload

**Chunk**:
A run of at most 1 MiB of the bytes of a conversation file or of a **Side file**, numbered from 0 in its copy, which starts at the byte after the chunk before it and never changes once kept.
_Avoid_: part, segment, block

**Side file**:
The newest version the server keeps of one file an agent holds beside a conversation, attached to one **Conversation copy** and sharing its fate: who reads it, when it is pruned or deleted, what it counts in the size.
_Avoid_: attachment, sidecar, companion file

**Moved copy**:
A conversation copy its member marked as the only one left, since their device no longer has the file.
_Avoid_: archived copy, orphan, offloaded conversation

**Copy deletion**:
The removal, asked by a member, of every conversation copy the server holds of their own conversations of one task. Unlike a **Prune** of the server storage, it leaves nothing of the copies, their counters included, but a copy marked as moved, the only one left of its conversation, stays until its device takes it back (ADR-0357).
_Avoid_: withdrawal, purge, erasure

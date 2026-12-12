# Server conversations

The copy of each member's conversations with their agents, as the organization's server keeps it: one way, from each device, its content read by no one for now and only its figures shown in the organization's **Insights**, under the **Storage policy** of the organization (ADR-0112, ADR-0194), in the same **Blob store** as the documents, under **Blob keys** of its own (ADR-0101, ADR-0199). `AppendConversationChunkCommand` carries it, and `ChunkDomainService` holds its rules.

## Language

**Conversation copy**:
What the server keeps of one member's conversation file: its chunks from the first byte, which put end to end give the file back, a rewritten file starting a new copy; once pruned, it keeps its counters but has lost its first chunks, or all of them. Not the **Conversation copy** of the session module, which the host keeps on the device to resume a session.
_Avoid_: transcript, backup, upload

**Chunk**:
A run of at most 1 MiB of the bytes of a conversation file, numbered from 0 in its copy, which starts at the byte after the chunk before it and never changes once kept.
_Avoid_: part, segment, block

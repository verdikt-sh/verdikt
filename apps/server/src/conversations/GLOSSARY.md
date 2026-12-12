# Server conversations

The copy of each member's conversations with their agents, as the organization's server keeps it: one way, from each device, read by no one for now, under a cap the operator sets (ADR-0112), in the same **Blob store** as the documents, under **Blob keys** of its own (ADR-0194). `AppendConversationChunkCommand` carries it, and `ChunkDomainService` holds its rules.

## Language

**Conversation copy**:
What the server keeps of one member's conversation file: its chunks from the first byte, which put end to end give the file back, a rewritten file starting a new copy. Not the **Conversation copy** of the session module, which the host keeps on the device to resume a session.
_Avoid_: transcript, backup, upload

**Chunk**:
A run of at most 1 MiB of the bytes of a conversation file, numbered from 0 in its copy, which starts at the byte after the chunk before it and never changes once kept.
_Avoid_: part, segment, block

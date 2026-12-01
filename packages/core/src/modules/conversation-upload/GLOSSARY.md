# Conversation upload

Sending the conversations of the member signed in on this device to the organisation's server, one way (ADR-0112), for the server to keep as its own **Conversation copy** of each, as the [server conversations](../../../../../apps/server/src/conversations/GLOSSARY.md) define it, not the **Conversation copy** the session module keeps on this device to resume a session. `ConversationUploadService` hears `ConversationKeptEvent` each time the session module keeps a conversation, records a conversation upload for the member the server names, and sends what the conversation file added since the last chunk the server stored, one chunk at a time, one conversation after the other; `ServerStateChangedEvent` and `ServerCheckedEvent` make it try again, and the first round of each member also takes back the uploads still followed that changed in the last 30 days. Nothing waits for it: neither the start of the host nor the hook report that kept the conversation, and the stop of the app waits a few seconds at most for the chunk in flight. It sends nothing while the app runs solo, while the server is out of reach, has ended the session or is incompatible, or when the server's last check did not name the `conversations` feature. `ConversationFollowDomainService` says what to send next from the size of the file and the last bytes sent, `ConversationChunkDomainService` hashes and compresses a chunk, and `ConversationFilePort` reads the file's size and bytes.

A chunk is written down as pending before it is sent, so a send cut by the network or by a stop of the app sends the same bytes again, which the server takes as already stored. A file shorter than what was sent, or whose last bytes sent no longer match, starts a new copy from its first byte. The server's refusals settle the upload: a hash mismatch or a second conflict in a row leaves it refused, a file over 256 MiB leaves it too large, and a full store stops every upload until the app starts again; a first conflict starts a new copy. A conversation file gone before it could be sent leaves the upload missing, with what was not sent lost to the server, until the conversation is kept again with its file back. A conversation that cannot be read or recorded on this device is left aside until it is kept again, and the others go on.

## Language

**Conversation upload**:
The sending of one of a member's conversations to the server, which this device follows until the server refuses it, the file is too large, or the file is gone (missing, until it is kept again).
_Avoid_: conversation sync, transcript upload, backup

**Chunk**:
A run of the bytes of a conversation file that the server stores as one piece of its **Conversation copy**; the same name the server conversations give it.
_Avoid_: part, segment, block

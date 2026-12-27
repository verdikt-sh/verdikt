# Conversation download

Bringing back to this device, to be read, a conversation the member sent to the server of the organisation its task belongs to (ADR-0289). `ConversationDownloadService.availabilityOf` says, for each session of a task, whether the server has its conversation, or why not: the task is not shared, the server keeps none, has pruned it or holds one too large, is too old to give it, or is out of reach. `ConversationDownloadService.downloadedAmong` says which are already on this device, without the network, and `ConversationDownloadService.download` brings one back: `ServerCopyDomainService` picks the longest complete copy of the session's conversation, since one started anew may have stopped short, its chunks come a few at a time and are each checked against their hash, and a cut or a stop of the app keeps those that came for the next call. `DownloadedConversationPort` keeps them on the disk beside the database, checks them all again as it puts them end to end, and gives the conversation its final name only once it is whole; a download is bounded with the others to 1 GiB, the one used the longest ago removed first, and one unused for 30 days is removed at the next start or download. The module registers itself through `SessionService.showDownloadsOf`, so that the page of a session shows its downloaded conversation once the **Conversation file** is gone; showing one never downloads it.

## Language

**Downloaded conversation**:
The server's **Conversation copy** of a conversation of the member, brought back whole to this device to be read. It is never put back for a resume, since its flow secrets are masked and its tool results were never sent.
_Avoid_: restored conversation, cached transcript, offline copy

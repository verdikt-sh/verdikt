---
status: accepted
---

# 0360 — A secret Verdikt forgets at a restart is found again in its conversation

[ADR-0209](0209-flow-secrets-stay-on-the-device-and-are-masked-wherever-a-script-text-leaves.md) masks every value Verdikt knows in a conversation it sends. Some of these values live in memory only: those read from the shell, from an env file or for a run that was deleted. A conversation sent masked was therefore sent again readable once Verdikt had restarted, by a new copy, a past sending or a move. This completes 0209; all it says stands.

**The conversation itself says where the value was.** Each time a conversation is kept, whether or not it is sent, and before any of its bytes leave, `MaskedPlacesService` writes to `conversation_masked_places` its **Masked places**: where each such value first stands in the conversation and in each file beside it, as offsets, and a hash of the bytes before it with the secrets hidden. Neither the value nor a hash of it is written. The first time a conversation is needed after a restart, the value is read again at that place, in the agent's file or in the copy the host keeps, and joins the values the mask knows, so every sending, every file beside and every proof hides it, wherever it stands.

**What cannot be found again is not sent.** A place whose surroundings changed is not trusted, and a conversation with a secret found at none of its places is held. A database that held such a value once is held for good. A value of a deleted run stays masked until Verdikt quits.

**Memory holds the conversations used last.** What was read of the last 128 conversations stays in memory; an older one is recalled from its record. When Verdikt quits, it looks once more at the conversations of the sessions changed since it started, the latest first, for three seconds at most.

**A move never sends again what the server shows masked.** When the server's copy shows `*` where this device would send something else, the conversation stays here, with a reason of its own ([ADR-0357](0357-a-conversation-leaves-this-device-once-its-server-is-proven-to-hold-it.md)).

## Consequences

- A conversation last kept before this record existed has no place written: only the rule of the moves protects it.
- A value first written after the last time its conversation was kept is not known when Verdikt crashes before it keeps it again, nor when it stands only in a file beside the conversation at the quit.

Set aside: applying the recorded offsets themselves as the mask, which fits neither a file that is rewritten nor a value written again after the restart; writing those values to the secret store, which would keep on disk secrets the user chose to keep elsewhere.

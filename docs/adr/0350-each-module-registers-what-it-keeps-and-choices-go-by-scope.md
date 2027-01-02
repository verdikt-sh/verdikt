---
status: accepted
---

# 0350 — Each module registers what it keeps, and storage choices go by scope

What Verdikt keeps on a device is spread over many modules: worktrees, conversations, code copies, documents of other members, history, caches. Nothing told its whole size, each cap was decided by its own module, and what a device sends to an organisation was written into each upload.

**A core module, `device-storage`, holds the kinds, the choices and the answers.** A module that keeps something registers a **Device kind** at start, with how to measure it, list it and, when it can be removed by hand, remove it. The device storage imports none of them. This is the shape the server already has with its **Stored kinds** ([ADR-0194](0194-what-the-server-keeps-and-how-it-deletes.md)), so a new kind is an addition. A kind that fails to measure or list is named as unread and leaves the others on the screen.

**A choice has a scope: by default, Personal tasks, or one organisation.** Only what the user changed is written, in one preference, and each scope takes the rest from the default. A default that changes in a later version thus reaches everyone who never touched it.

**Sending is one pure function, shared by the app and the server.** `resolveSend` lives in `@repo/server-contract`, the one package both import. The first answer wins: a Personal task never sends, then what the organisation requires or refuses, then the member's choice for that organisation, then their default. The rest of a conversation, `side`, goes only with the conversations, even when it is required, since it means nothing without them. The load of the computer is never required: a server refuses that rule and an app reads it as a choice.

**The rules of an organisation are kept in the database.** An upload asks before it sends, also offline and just after a start, so the last rules read are a row per organisation. Before the first read, and with a server that has no rules, the defaults are what every version sent until now (since replaced in part by ADR-0355, which sends nothing before the first read). A server reached that no longer offers rules, after a return to an older release, has its row forgotten; one that is only out of reach keeps it.

**What cannot be read does the least harm.** Choices that cannot be read remove nothing, and send only what is required. Rules that cannot be read send nothing until the server gives them again. Neither is replaced by a default, which could delete or send what the user had refused.

**An action that is not built is refused by name.** The contract of the screens is complete before the parts that remove and move are. Their lists are empty, and their actions answer `DEVICE_STORAGE.NOT_AVAILABLE`, never a success that did nothing.

The trade-off: a module that forgets to register keeps data no screen shows, which only a guard over the database can catch. The sizes are measured by each module in its own way, so two kinds may count the same block of a disk.

Set aside: one module that reads the tables of all the others, which ties it to each of their changes; the sending rules in the insights or the sync, which would each own a part of the answer; asking the server at each upload, which says nothing offline.

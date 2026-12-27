---
status: accepted
---

# 0288 — The `.env` of a project gives keys to its tools

A tool, a script kept in the project that a person, a flow or an agent runs, often needs a key the project already has in its `.env`. Asking each member to type it again in Settings › Secrets would be a needless step, and reading it from the shell would say "found" on one Mac and leave a colleague unable to tell where it came from. This adds to [ADR-0209](0209-flow-secrets-stay-on-the-device-and-are-masked-wherever-a-script-text-leaves.md), which stays accepted; nothing changes for the scripts of flow steps.

**A key a tool names is looked up on the device, then in the `.env` of the project, never in the shell environment.** The secret shelf comes first, so a member can use a key of their own without touching the file. While the shelf is unreadable, the `.env` is not a way round it: the key is unreadable, as for a flow step, since the shelf may hold another value.

**Only the `.env` at the root of the main checkout is read.** A worktree usually has none, and an agent can write one there. The caller gives the root of the repo, never the folder the tool runs in, and a tool run outside any project has no `.env`. `.env.local` and the other variants are not read.

**The file is read at each launch and never copied.** No value of it is stored, logged, sent or shown: a screen only says that the key comes from `.env`. A file that is there but cannot be read is said apart from a missing key, since saving the key in Settings also answers it.

**Its values are masked like the others, for as long as Verdikt runs.** Each value a tool asked for joins the masks before the tool starts, and stays there after the file changes, since a process started with the old one may still print it. The same name in two projects masks both values. The lines of a value on several lines are masked one by one, whether it comes from the `.env`, the shelf or the shell, since a log is masked by line. Only the keys tools name are masked: masking the whole file would hide words such as `production` everywhere. As for a shell secret, a value shorter than 8 characters is not masked.

**A secret may be limited to tools as well as flows.** One limit names both. A secret limited to flows before tools existed names no tool, so it stays hidden from all of them, and a secret limited to tools only reaches no flow. A limit that names nothing is refused. The limit holds names alone, as it does for flows: a tool of the same name in another project, or a personal one, gets the secret too, once the user trusts that tool.

**Verdikt reads the format with a small reader of its own.** `util.parseEnv`, in the Node 24 of the repo and of Electron, gives a name followed by `= ` the text of the next line, keeps `export` in the name of an empty value, and cuts a value at an escaped quote. A key handed over under the wrong name is worse than a missing one. The reader takes `NAME=value`, quotes, `export` and `#`, and leaves `${OTHER}` as written.

The trade-off: an agent whose permissions let it read the `.env` still can, as before Verdikt; the masks only cover what a tool named. The masks live in memory, so after a restart a value is masked again only once a tool asks for it; what was written before was masked when it was written.

Set aside: copying the `.env` into the secret shelf, which would keep a second value that goes stale; reading the `.env` of the worktree; the shell environment as a third place.

# Friction

Friction is what an agent says slowed it down in a repository, a tool, a doc or a convention, kept on this device so the team can fix it.

`FrictionService` handles the session module's `FrictionReportedEvent`, which an agent's **Agent command** raises through the **Hook receiver** (see [Session](../session/GLOSSARY.md)). It asks `TaskService.originOf` for the organisation, the owner and the repository of the session's task: a task of one's own made solo has no organisation, and a task picked up from a member carries its organisation and the write identity of the member who reported it. It gives the **Friction** an id of its time, masks in its sentence the secrets `FlowSecretService` knows at that moment, and appends it to the **Friction log**; a friction of a task the task module does not know is logged and dropped, and a write that fails is logged without failing the event. The **Friction log** is the `FrictionLogPort`: `FileFrictionLogAdapter` appends one versioned JSON line per friction, `{"v":1,"value":…}`, to `frictions.jsonl` beside the database, readable by its user only, its writes queued, and refuses a friction past 32 MiB, which `FrictionService` logs; `InMemoryFrictionLogAdapter` keeps them for the tests. `FrictionLineMapper` writes and reads the lines: `readFrom` reads the lines after an offset, up to the last complete one, gives a line it cannot read as no friction, so a reader steps over it, and stops before a line a newer Verdikt wrote, which waits for that version (ADR-0182).

`FrictionService` also sends the **Friction log** to the organisation's server. Each `FrictionReportedEvent`, after the append, and each `ServerStateChangedEvent` and `ServerCheckedEvent` start a coalesced round, which the app waits for up to 5 seconds when it shuts down. A round goes through each organisation the device is connected to, and sends to one only while a member is signed in there, its server is in reach and its last check named the `frictions` feature, the same gate as the conversation upload, and while the frictions are sent to that organisation and its server has room for them, asked before each batch; when they are turned on or become required, the **Friction upload** goes back to the start of the log once, and the server ignores what it has (ADR-0355). It reads the log from the **Friction upload** of that member, 100 lines at a time; `FrictionBatchDomainService` keeps of each page the frictions of that organisation and that owner whose task is still there, asked of `TaskService.lastOrgIdsOf` before each batch and for deleted tasks too, so a friction of a solo task, of another organisation, of another member or of a task taken back to Personal stays on this device, and `FrictionReportMapper` turns each into what the server takes, skipping and logging only one the server's contract would refuse. Each batch goes through `ServerService.callFrictions`, and the **Friction upload**, a row of the host's `friction_upload` table keyed by organisation and member, moves to the end of the page only once the server stored it; an unreadable line is logged and stepped over, a batch the server refuses keeps its place and waits for the next round, and a server out of reach ends the round where the last batch was stored, so the next round sends the rest and the server, idempotent by member and id, never keeps one twice.

## Language

**Friction**:
One sentence an agent reports about what slowed it down, with the task, session, repository, model, agent and agent version it was reported from.
_Avoid_: complaint, feedback, issue

**Friction log**:
The record of this device that keeps each **Friction** in the order agents reported them, only ever added to, and read back from where a read ended.
_Avoid_: friction database, friction queue

**Friction upload**:
How far the **Friction log** was sent to the server for one member of one organisation: the point of the log up to which the server stored every friction of that member.
_Avoid_: friction cursor, friction sync

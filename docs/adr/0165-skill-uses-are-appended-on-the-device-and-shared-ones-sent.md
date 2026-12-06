---
status: accepted
---

# 0165 — Skill uses are appended on the device, and the shared ones sent

An organisation wants to know which of its skills and flows its members call, and in which tasks. Each skill call a session reports is a fact that never changes once it happened, and most of them concern only the member who made them.

**The device appends every call to a file of its own.** `SkillUseService` writes one JSON line per call to `skill-uses.jsonl`, next to the host's database, and never rewrites it. A line carries its own version, and a line a stop cut short is skipped by every reader. The file is not a synced table: nothing on the device reads it back to show it, and a log that only grows needs no row per call in SQLite.

**The device sends the shared calls, once each, from a byte offset.** For each organisation it is connected to, the host keeps a **Skill use upload**, a row of `skill_use_upload` with the offset of the file it reached. Once the server offers the `skill-uses` feature and is in reach, `SkillUseUploadService` reads up to 500 lines from that offset, keeps only the shared ones and sends them in one `skillUses.append` call; the offset moves past the batch only once the server took it, or refused it as invalid: such a batch would be refused again forever, so it is logged and skipped, while a server out of reach, a session ended or an error keeps the offset. The first time a device is connected to an organisation the offset is 0, so the whole file is read once, but only the calls of that organisation's tasks go, and a call made while out of reach goes when the server is back.

**The upload waits for the sync engine to adopt the tasks.** Whether a call is shared depends on its task's organisation, and attaching to an organisation moves the device's tasks under it, the tasks created solo included. The server publishes one event to both the sync engine and the upload, so the upload could read the file before the tasks moved, judge their calls as another organisation's and move the offset past them for good. The upload therefore reads nothing for an organisation until `SyncService.attachedOrganisation` names it, which it does once the sync engine attached to it and restamped the device's writes, and tries again on the `SyncOrganisationAttachedEvent` the engine publishes then. Waiting on the sync engine's own state, rather than on its event alone, keeps the order after a restart in the middle of an attachment and for a call recorded during one. A call is shared when:

- its task belongs to that organisation, or, when the task is gone, the line names that organisation;
- its skill is at the organisation or project level, never personal;
- a personal flow it fell in is left out: flow, flow level, run and step are sent empty;
- it fits the schema of a shared call, which `packages/server-contract/src/shared-skill-use.ts` holds for the contract and the device alike, with the size of a batch; a call that does not fit stays on the device with a warning, so it never makes a whole batch refused.

The member and the organisation are not sent: the server takes them from the session.

**The server keeps each call once and changes none.** `skill_use` on Postgres is keyed by organisation and id, a replayed call is ignored (`on conflict do nothing`), and the answer says how many it kept. A batch holds at most 500 calls. The table has no index beyond its key and no foreign key: nothing reads it yet, and the queries that will read it choose their index.

Set aside: judging each call as it is read and holding the offset on a call whose task still belongs to another organisation, which cannot tell a task about to move from one that stays the device's own; syncing the calls as rows of the synced tables, which would send every call to every device of the organisation, personal ones included, and make the device keep each call twice; sending each call as it happens, which loses the calls made while out of reach and costs a request per call.

---
status: accepted
---

# 0202 — One member per organisation on a device

ADR-0183 lets a device connect to several organisations, one session each, and replaces the session of an organisation connected again. It did not say whose session may replace it. Signing in as another member of an organisation this device already worked in mixed two members' work under one organisation: rows written as the first stayed attached while the second's session sent and pulled, and a Disconnect then gave the second member's Personal the first member's tasks.

**A device holds the work of one member per organisation.** The **Holder** of an organisation is the member whose work this device holds in it: the member of its live session, and the `owner` of every `sync_organisation` row of that organisation not leaving. `SessionAdoptionService.adopt` refuses a session of an organisation whose Holders are known and do not include the member it signs in, before it writes anything: it ends the new session on the server, keeps the session it had, and throws `ServerOtherMemberException`. The same member signing in again, through Connect, an access link or a password reset, replaces the session as ADR-0183 says. A session whose organisation or member is not known is not compared.

**The sync module names the Holders, the server module decides.** The server module declares `HolderSource`, and `SyncHolderService` answers it from the rows of the sync module, registering itself through `ServerService.answerHoldersWith` when the module starts, so neither module reads the other's tables (ADR-0016, ADR-0017). Without a source, only the live session names a Holder.

**The refusal says who to sign in as.** The exception carries the organisation's id and name, and the Holder's name and email, which the page shows (ADR-0203). The **Member directory** keeps the email of the member who signed in, in a nullable `email` column of `member_directory`, so the refusal can name them after their session ended; the email of another member is never kept. The Connect form offers the way out: "Disconnect it first." opens the organisation while it is still connected, and "remove {organisation} from this Mac" opens the Disconnect dialog once it has no session, after which the member signs in again.

Rejected: replacing the session and its rows with the new member's, which would hand one member's unsent work to another; a refusal whenever the organisation is connected, which would forbid the same member resetting their password; counting the rows of a leaving organisation, which would refuse a member while the organisation is being removed; reading the sync tables from the server module, which ADR-0017 forbids.

---
status: accepted
---

# 0171 — The load goes to the server one way, hourly, only for a member who shares

The load history of [ADR-0170](0170-the-load-history-attributes-each-process-to-one-group-and-keeps-minutes-and-hours-by-age.md) stays on the device. An organisation that wants to know what its tasks cost to run, across its members' machines, needs those hours on its server.

**Only a member who said yes shares, and only from that yes on.** The load sharing is the `loadSharing` preference, `{organisationId, memberId, since}` or nothing (since replaced in part by ADR-0355, which makes it a choice for each organisation), and it counts only while it names the membership the device is signed in with: a device used alone, or signed in to another organisation or as another member, sends nothing. Hours that started before `since` are never sent, and saying no then yes again moves `since`, so the hours in between stay on the device.

**One way, by the hour, through its own route, not the sync.** `LoadUploadService` sends the finished hours of `load_hour`, never minutes and never the current hour, every hour and each time the server's link or check changes, to `POST /load/hours` of the `load` feature, at most 500 rows a call. Each row carries its hour's figures with what explains them: the repo's name and its remote without the user, the app versions, the machine, and for a task, or for the tasks of a repo with load that hour, the commits (the hash alone, never the branch, whose name comes from the task), skills and flows of that hour, each list and name cut to what the contract accepts; no path, no argument and no account. The sync is set aside: these rows are never edited, never read back by a device and would grow every member's pull.

**The server keys a row by the device, and a resend is a no-op.** `member_load_hour` is keyed by the device, the hour, the subject and the part, the device being the viewer's session id, which stays the same across token refreshes; the member comes from the session, never from the body. A row sent again is ignored, so the device advances `load_upload.sent_through` only after the server answered, and a cut or a refusal sends the same rows again next time. A batch never stops inside an hour, so the position is always the end of a whole hour. The server keeps these rows with no age limit for now: nothing deletes them until issue #103 adds a retention.

Set aside: sending minutes, which multiplies the rows by sixty for a precision no organisation view needs; sending through the sync's outbox, as above; asking the server for what it holds before sending, which costs a call per round for what the key already settles; sending without a load sharing and filtering on the server, which would put a member's machine data on a server they did not agree to.

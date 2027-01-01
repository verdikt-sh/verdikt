---
status: accepted
---

# 0195 — A device tells its organisation whether it shares its load

Only a member who said yes shares the load of a device, and a device that does not share sends nothing ([ADR-0171](0171-the-load-goes-to-the-server-one-way-hourly-only-for-a-member-who-shares.md)). So an organisation that reads no load cannot tell a member who declined from one whose device was off, or whose app is too old. Its owners and admins now read, in the Insights, who shares. This completes ADR-0171, all of which stays accepted.

**The device says yes or no, and nothing else.** `POST /load/sharing` takes `{ shares }`, the answer of that device for the member signed in on it. It names no reason, no machine and no date, and it is sent by a device that does not share too: the one thing a member who declined now sends is that they did. The member and the device come from the session, never from the body.

**At each server check, and when the preference changes.** `LoadSharingService` tells each organisation the device is connected to what the `loadSharing` preference says of it: yes to the one membership it names, no to every other (since replaced in part by ADR-0355, where each organisation has its own answer). Nothing is queued: an answer that could not be sent is worked out again at the next check, so a change made offline arrives with the reconnection, and a lost answer costs one interval. An app sends it only to a server that announces the `insights` feature, which is the first one to have the route.

**The server keeps the last answer of each device, and shows one state per member.** `load_sharing` is keyed by the device. A member shares once one of their connected devices does, does not share once one answered no and none yes, and is not known yet otherwise. A device whose session ended no longer counts, and a member who left is not listed.

**What it shows stays within the organisation's tasks.** The load figures beside it leave out a task the organisation's server does not hold, and a repo that none of its tasks is in, so a Personal task or repo measured on a member's device shows neither its name nor its figures.

Set aside: deducing "does not share" from the absence of rows, which accuses a member whose device is only off; a yes or no inside the headers of every call, which would send it far more often than it changes; telling the server only when the preference changes, which leaves every device that never changed it unknown; a list per device, which tells an admin how many machines a member has.

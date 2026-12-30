---
status: accepted
---

# 0339 — An organisation receives only the load of its own tasks

The load history of [ADR-0170](0170-the-load-history-attributes-each-process-to-one-group-and-keeps-minutes-and-hours-by-age.md) covers every task of the device, whatever its space, and the load upload of [ADR-0171](0171-the-load-goes-to-the-server-one-way-hourly-only-for-a-member-who-shares.md) sent all of it to the organisation the member shares with: the task ids, repo names, remotes, commits, skills and flows of the tasks of another organisation and of Personal tasks reached a server that [ADR-0195](0195-a-device-tells-its-organisation-whether-it-shares-its-load.md) only kept from showing them. Each space must stay independent, even when two organisations work in the same repo.

**The device sends Verdikt itself and the organisation's own tasks, and never a repo.** `LoadUploadDomainService.sharedWith` keeps, of each batch of roll-ups, Verdikt itself, which is the load of the device, and the tasks whose space, `TaskAggregate.spaceOf` of their organisation and the attached organisations, is the organisation shared with. A task the device no longer knows is of no space. A repo's roll-up is the sum of all its tasks' load on the device, whatever their space, so it would hand one organisation the load of another's tasks: it is never sent. The annotations, the repo name and the remote are looked up for the kept tasks alone.

**The server adds up a repo's load from the organisation's tasks.** For the load by repo and by Verdikt version, `LoadFiguresRepository` sums, for each device and hour, the hours of the organisation's tasks in that repo (or carrying that version), then takes the minute-weighted median and the highest value over those hours as for a task. A typical value of a repo is then the sum of its tasks' medians, and its peak the sum of its tasks' peaks: an upper bound, since two tasks rarely peak in the same ten seconds. The server stores no repo hour an older desktop still sends, and never reads one it stored before, so such a row can neither leak another organisation's load nor be counted twice.

**A roll-up kept back still moves the upload position.** The position stays the last roll-up the server stored, or the end of the batch's last hour once its kept roll-ups were stored, so a batch the filter empties costs no call and is not read again.

Set aside: sending a repo's hour to each organisation whose tasks used the repo, which hands one organisation the summed load of another's tasks; sending a repo's hour only when all its tasks with load that hour are the organisation's, which keeps an exact repo peak but drops the hours two organisations share and keeps a filter on the device that the server can do from task rows; and filtering on the server, which still puts the other spaces' names and annotations on a server they do not belong to.

This replaces, in the section "One way, by the hour, through its own route, not the sync" of ADR-0171, the rows sent for the tasks of a repo with load that hour: a device sends no repo row, only Verdikt itself and the tasks of the organisation it shares with. The rest of ADR-0171, and ADR-0195, stay accepted.

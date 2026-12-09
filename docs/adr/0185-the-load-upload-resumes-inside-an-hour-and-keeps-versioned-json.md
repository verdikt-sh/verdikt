---
status: accepted
---

# 0185 — The load upload resumes inside an hour and keeps versioned JSON

[ADR-0171](0171-the-load-goes-to-the-server-one-way-hourly-only-for-a-member-who-shares.md) sends the roll-ups to the server at most 500 rows a call and moved `sent_through` only once a whole batch was stored, by the hour. An hour with more rows than one call takes, or a batch cut after its first call, sent the calls the server had already stored again at the next upload, and could never get past an hour the server kept refusing part of.

**The upload position names a roll-up, not an hour.** `load_upload` keeps, next to `sent_through`, the **Load group** of the last roll-up the server stored (`sent_subject`, `sent_subject_id`, `sent_part`, SQLite migration 0051), empty once the whole hour was. Roll-ups go in the order of their hour, subject, subject id and part, and the upload saves its position after each call the server answers, so a cut upload resumes at the next roll-up. The rows of a batch are still worked out together before it is cut into calls, so a repo's row names the commits of its tasks whatever call they go in. A row the server gets twice is still ignored by its key.

**JSON a table keeps goes through `versionedJson`.** The machine of a `machine` annotation and the server's `versions_json`, `commits_json`, `skills_json` and `flows_json` of `member_load_hour` are written as `{"v":1,"value":…}`. On the device, a machine annotation written before this reads as no machine with a warning in the log, an annotation of a kind the app does not know is left out, and the row sent for its hours carries the machine now, as when no annotation names one. On the server, Postgres migration 0018 is changed in place: no release ran it, so no released database holds the earlier shape; a dev or e2e database that already ran it must be recreated.

**The subject and part a device sends are text the server does not check against a list.** The contract takes any `subject` and `part` of 1 to 32 characters, as [ADR-0007](0007-the-app-and-the-server-stay-compatible-until-a-floor-says-otherwise.md) asks of what a newer device may name; the device still sends only the groups it knows, and leaves out a roll-up whose group it cannot read.

**The load history is four aggregates behind four repositories.** `LoadMinuteRepository`, `RollUpRepository`, `AnnotationRepository` and `LoadUploadRepository` each keep and trim their own table; the load services no longer query the database themselves.

Rejected: keeping the position by the hour and sending each hour in one call whatever its size, which the contract's 500 rows forbid; a position as a count of rows into an hour, which a roll-up made late would shift; and reading the earlier, unversioned machine JSON as well, which would keep alive a format no release wrote.

This replaces, in ADR-0171, that the upload moves its position by the hour once a whole batch is stored.

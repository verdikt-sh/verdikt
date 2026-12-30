# Load history

The host keeps how much CPU and memory each task, each repo and Verdikt itself took on this device, in four tables of `app.db` only the host has (ADR-0170). The terms are those of the load module's glossary (`packages/core/src/modules/load/GLOSSARY.md`).

## Tables

`load_minute` has one row per minute and **Load group**, written at most a minute after the minute ends and kept seven days:

| Column          | Type    | Meaning                                                                                                                                                   |
| --------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `minute`        | text    | the start of the minute, an ISO 8601 time in UTC                                                                                                          |
| `subject`       | text    | `app`, `repo` or `task`                                                                                                                                   |
| `subject_id`    | text    | the repo's or task's id, empty for `app`                                                                                                                  |
| `part`          | text    | `all`, `session`, `script`, `container` or `other`                                                                                                        |
| `samples`       | integer | how many samples the minute holds, six at most                                                                                                            |
| `cpu_median`    | real    | the median CPU share of the samples, in percent of one core; a minute written in two parts, as across a restart, weighs each part's median by its samples |
| `cpu_peak`      | real    | the highest CPU share of the samples, in percent of one core                                                                                              |
| `memory_median` | integer | the median memory of the samples, in bytes                                                                                                                |
| `memory_peak`   | integer | the highest memory of the samples, in bytes                                                                                                               |

`load_hour` has the same columns with `hour` for `minute` and `minutes` for `samples`, one row per ended hour and group, kept ninety days. Its `cpu_median` and `memory_median` are the median of the hour's minute medians, not the median of every sample, and its peaks the highest of the minute peaks.

`load_annotation` (`id`, `at`, `task_id`, `kind`, `value`) holds what changed on the device at a time, kept ninety days, one row each time a value differs from the last one written for that task and kind since Verdikt started:

| `kind`    | `task_id` | `value`                                                                                                  | Written                                               |
| --------- | --------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `version` | empty     | the app version                                                                                          | at each start                                         |
| `machine` | empty     | versioned JSON `{v: 1, value: {chip, cores, memoryBytes, os, osVersion}}`                                | at each start                                         |
| `docker`  | empty     | `reachable` or `unreachable`                                                                             | when Docker starts or stops answering                 |
| `turn`    | the task  | `on` or `off`                                                                                            | when the task turns on or off                         |
| `script`  | the task  | `<script> <fingerprint>`, the SHA-256 of the bytes the run starts                                        | when a script run starts                              |
| `commit`  | the task  | `<sha> <branch>`, the commit the worktree is on and the task's branch                                    | at a flush, for each task that is on                  |
| `skill`   | the task  | the skills of the current flow steps of its sessions, sorted and separated by `, `; empty once none runs | at a flush, for each task that is on, when it changes |
| `flow`    | the task  | the flows its sessions run, sorted and separated by `, `; empty once none runs                           | at a flush, for each task that is on, when it changes |

The branch, skill and flow names go through the logs' redaction before they are written, and no process argument and no step argument is ever stored.

`load_upload` (`organisation_id`, `member_id`, `sent_through`, `sent_subject`, `sent_subject_id`, `sent_part`) holds the upload position of that membership: the hour and group of the last `load_hour` row the organisation's server stored, the group empty once the whole hour was (ADR-0185).

## Upload to the organisation's server

A member who shares their load, the `loadSharing` preference naming the organisation and the member the device is signed in with, sends the ended hours of `load_hour` to the server's `POST /load/hours`, when the server offers the `load` feature (ADR-0171). The host sends every hour and each time the link to the server changes, the rows after the upload position, or from the yes when it is later, never the current hour, at most 500 rows a call, and moves the upload position after each call the server answered, so a cut upload never sends a stored row again (ADR-0185). It sends only the organisation's own load: Verdikt itself and the tasks whose space is that organisation. A task of another organisation, a Personal task and a task the device no longer knows stay on the device, and so does every repo row, since a repo's row is the sum of all its tasks on the device whatever their space; a row left out still moves the upload position (ADR-0339). A row is one hour of `load_hour` with what explains it:

| Field                              | From                                                                                         |
| ---------------------------------- | -------------------------------------------------------------------------------------------- |
| `hour`, `subject`, `part`, figures | the `load_hour` row; `subjectKey` is its `subject_id`, `taskId` the task's id for a task row |
| `repoName`, `repoRemote`           | the task's repo, as `host/path` without the user; no remote that is a path of the disk       |
| `versions`                         | the `version` annotations in effect during the hour                                          |
| `commits`, `skills`, `flows`       | the task's annotations in effect during the hour; none for Verdikt itself                    |
| `machine`                          | the last `machine` annotation before the hour ended, or the machine now                      |

The server keeps them in `member_load_hour` of its Postgres database, keyed by the device, the hour, the subject, the subject key and the part, the device being the member's session; a row sent again is ignored, and so is a repo row an older desktop still sends (ADR-0339). Its `versions_json`, `commits_json`, `skills_json` and `flows_json` hold versioned JSON lists, `{"v":1,"value":[...]}`. To see what it holds:

```sql
select hour, subject, part, minutes, repo_name, cpu_median, memory_peak
from member_load_hour
where member_id = :member_id
order by hour desc;
```

## What the organisation sees

Whether it shares or not, a device tells each organisation it is connected to a yes or a no, and nothing else, with `POST /load/sharing`: at each check of a server that offers the `insights` feature, and when the `loadSharing` preference changes (ADR-0195). The server keeps the last answer of each device in `load_sharing` (`device_id`, `member_id`, `shares`, `updated_at`).

The owners and admins read, in the **Load** tab of the Insights, where a member reads the load of their own devices alone, without who shares:

| What                                | From                                                                                                                                                                                                                                                                                                           |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| who shares, member by member        | _Shares_, _Does not share_ or _Not known yet_, from the answers of their connected devices, and the last hour the server received from them                                                                                                                                                                    |
| the load of the tasks and the repos | the task `all` rows of the period; the median CPU is that of the hours, each weighed by its minutes, and the peaks are the highest. A repo's hour is the sum, on one device, of the hours of the organisation's tasks in it, so its median adds up its tasks' medians and its peak their peaks, an upper bound |
| the load by Verdikt version         | the task rows, summed for each device and hour as for a repo; an hour in which two versions ran counts for both                                                                                                                                                                                                |
| the load by commit                  | the task rows; an hour on two commits counts for both                                                                                                                                                                                                                                                          |

A task the organisation's server does not hold is left out, and a repo shows only the load of the organisation's tasks in it: the load of a Personal task or of another organisation's task never shows. A repo row stored before ADR-0339 is never read.

## Reading the figures

For an end-to-end test, `VERDIKT_TEST_LOAD` holds JSON that overrides the timings of the load module, such as `{"sampleMs":500,"flushMs":2000,"uploadMs":10000}`.

A CPU share is a share of one core, so a task busy on four cores reads 400. A task's `all` row is the sum of its parts at each sample, and a repo's the sum of its tasks, before the median; on the server, a repo's figures are summed from its tasks' hourly figures instead, after each task's median.

The `container` part is read from Docker's Engine API over its unix socket, found as the `docker` command finds it: `DOCKER_HOST` when it names a unix socket, then the current Docker context, then the usual sockets of Docker Desktop, OrbStack, Colima and Linux. A container belongs to a task when its compose folder, one of its compose files or one of its bind mounts is inside the task's worktree or one of its lane worktrees, or else when it publishes a port of the task's range or of a lane's. Its CPU share comes from the difference of its CPU time between two samples, and its memory is what it uses less the page cache it could give back, as `docker stats` shows. On Linux, a process inside a running container is counted only through its container. When Docker does not answer within two seconds, the tasks are measured without containers and Docker is tried again thirty seconds later.

## Example queries

The tasks that took the most CPU over the last hour:

```sql
select subject_id, max(cpu_peak) as peak, avg(cpu_median) as typical
from load_minute
where subject = 'task' and part = 'all' and minute >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour')
group by subject_id
order by typical desc;
```

The memory Verdikt itself held, hour by hour, over the last day:

```sql
select hour, memory_median / 1048576 as median_mib, memory_peak / 1048576 as peak_mib
from load_hour
where subject = 'app' and hour >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 day')
order by hour;
```

How a task's load splits between its sessions and its scripts this week:

```sql
select part, avg(cpu_median) as cpu, avg(memory_median) / 1048576 as memory_mib
from load_hour
where subject = 'task' and subject_id = :task_id and part <> 'all'
group by part;
```

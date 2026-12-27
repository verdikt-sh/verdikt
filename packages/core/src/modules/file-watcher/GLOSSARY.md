# File watcher

Capability: tells a module when the files of a folder it watches change.

`FileWatcherService` watches one folder, and its subfolders only down to the depth a watch asks for (none by default), through `@parcel/watcher` in the host (ADR-0070), and gives the folder's watcher a `changed` signal when a file it keeps changes, the filter getting the file's path from the folder, or a `lost` signal when the folder goes. A folder reached through a symbolic link is watched where it really is, under the names it was asked by, and is lost once its path leads somewhere else, or leads back to it after a parent folder was moved away, which is checked every two seconds. While the parent is away nothing is signalled, so that a page keeps what it shows. The worktree module watches a task folder with it, two levels down for its `variants/<label>/` folders (ADR-0225), and the flow and tool modules follow the folders their flows and tools are read from: `FileWatcherService.follower` keeps a folder watch on each folder of a plan, looks again every two seconds for one that is missing, and lets go of one the plan no longer names.

## Language

**Folder watch**:
One folder watched for the files a filter keeps, until it is stopped or lost.
_Avoid_: subscription, listener

**Change signal**:
What a folder watch gives when a kept file of its folder is added, written or removed: `changed`, or `lost` once the folder itself is gone or can no longer be watched.
_Avoid_: event, notification

**Followed folder**:
A folder a module wants watched whether or not it exists yet, which gets a folder watch as soon as it does.
_Avoid_: planned folder, pending watch

# File watcher

Capability: tells a module when the files of a folder it watches change.

`FileWatcherService` watches one folder, and its subfolders only down to the depth a watch asks for (none by default), through `@parcel/watcher` in the host (ADR-0070), and gives the folder's watcher a `changed` signal when a file it keeps changes, the filter getting the file's path from the folder, or a `lost` signal when the folder goes. The worktree module watches a task folder with it, two levels down for its `variants/<label>/` folders (ADR-0225), and the flow module the folders its flows are read from.

## Language

**Folder watch**:
One folder watched for the files a filter keeps, until it is stopped or lost.
_Avoid_: subscription, listener

**Change signal**:
What a folder watch gives when a kept file of its folder is added, written or removed: `changed`, or `lost` once the folder itself is gone or can no longer be watched.
_Avoid_: event, notification

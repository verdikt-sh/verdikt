# Open in

The Open in list orders the apps and commands a task or a file can be opened in; its first visible item answers ⌘ O. `ListOpenInQuery` merges the list the user saved, kept as a preference, with the apps this device has, which `DetectedAppsPort` detects by bundle identifier on macOS and by the command on the `PATH` on Linux, from the catalog of the platform (ADR-0149); `SaveOpenInCommand` stores the whole list, and `OpenInListDomainService` holds the rules of both. The app reads the list again when the user comes back to its window, when Settings, Open in opens, and when a task opens five minutes or more after the last read or after a detection that failed, so an app installed or removed shows without a restart. `OpenTaskCommand` and `OpenFileCommand` launch an item on a task's worktree or on one of its files, through `LauncherPort`, with the plan and the verdict of `OpenInLaunchDomainService`. `OpenFileCommand` opens a task's file in the default editor, in its **Default app** (`with: "default-app"`, through `open` on macOS and `xdg-open` on Linux) or in the file manager (`with: "file-manager"`). `OpenInService.reveal` shows a file another module names selected in Finder, or opens its folder in the file manager on Linux, the same way. A **Program file** is never handed to the system to open: `OpenInLauncherService`, which every opening of a file or a folder goes through, asks `ProgramFileDomainService` first and refuses it, while it still opens in an editor and is still shown in the file manager. `OpenInService.openInEditor` opens a file another module names in the default editor, launched from the folder the caller gives or else from the file's own folder, as `OpenFileCommand` does for a task's file from its worktree.

## Language

**Open in list**:
The ordered apps and commands Verdikt offers to open a task or a file in, which the Open in menu follows.
_Avoid_: editor list, open with

**Detected app**:
An app of the **Catalog** that this device has, which the user can hide from the menu but not remove.
_Avoid_: installed editor, integration

**Catalog**:
The apps Verdikt knows how to open on a platform, each named once: by bundle identifier on macOS, by the command that opens a folder in it on Linux. An app both catalogs hold keeps one id, so a saved list means the same app.
_Avoid_: app list, registry

**File manager**:
The app of the **Catalog** that shows a folder, Finder on macOS and Files on Linux, which is always detected. It keeps the id `finder` on both, so a saved list stays valid.
_Avoid_: Finder, as the name of the role

**Custom command**:
A name and a shell command the user adds to the list, run in the user's shell on the worktree or the file being opened, which `{path}` stands for (ADR-0062).
_Avoid_: script, custom editor

**Launch**:
Opening a task's worktree or one of its files in an item of the list, which belongs to the user once open (ADR-0061).
_Avoid_: spawn, execution

**Default editor**:
The first editor or custom command of the list that is not hidden, or the file manager (Finder, or Files on Linux) when there is none, which opens the files Verdikt cannot show.
_Avoid_: preferred editor, main editor

**Default app**:
The app the operating system names for a file's type, the one that opens the file when the user double-clicks it in the file manager.
_Avoid_: associated app, system app

**Program file**:
A file or a bundle that runs or installs something when the system opens it: an executable, a script a launcher runs, an installer, a disk image, or a shortcut that can lead to one. An ordinary folder never is, whatever its name ends with.
_Avoid_: binary, runnable file

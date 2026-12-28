# Command install

Capability: puts the `verdikt` command of this app within reach of the user's terminal.

The folder comes from `CommandLauncherPlaceService`: the user's own when their `PATH` has it, else the shared one when it needs no password, else the user's own with the line to add to a shell file, which Verdikt never edits (ADR-0316).

## Language

**Command launcher**:
The small file, named after the command of a release channel, that runs the command with this copy of the app and its data.
_Avoid_: binary, shim, symlink, wrapper

**Moved launcher**:
A command launcher that starts another copy of the app than the one that looks at it, which installing again repairs in place.
_Avoid_: stale, broken, outdated launcher

**File in the way**:
Another program with the name of the command, met first on the user's `PATH`. Verdikt neither replaces nor removes it.
_Avoid_: conflict, foreign file, collision

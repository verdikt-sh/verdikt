---
status: accepted
---

# 0149 — On Linux, Open in finds an app by its command and runs that command itself

Open in found its apps through macOS's Launch Services, by bundle identifier, and opened them with `open -b`. Linux has neither: on it the list offered only "Finder", and clicking it ran a `/usr/bin/open` that does not exist.

**Each platform has its catalog.** `MACOS_CATALOG` keeps the nine apps by bundle identifier; `LINUX_CATALOG` names each app by the shell command that opens a folder in it, such as `code {path}` or `ptyxis --new-window --working-directory={path}`, and calls its file manager Files. The module provides the catalog of the host platform under `OPEN_IN_CATALOG`, and picks the detection adapter the same way, each from a table over the host platform (ADR-0152), and the domain services take it from there, so a spec names the catalog it tests. An app both catalogs know keeps its id, so the saved list means the same app.

**An app is detected by its command on the agent's `PATH`.** `PathDetectedAppsAdapter` looks for the program of each command, an executable file in a folder of the `PATH` the agents get, the one a shell of the user would search. The file manager is always there. It reads a few folders and spawns nothing, so the list costs no process.

**A Linux app runs its program itself, without a shell.** The plan of a catalog app is its command split into a program and its arguments, `{path}` replaced inside the argument that names it, so the path is one argument whatever it holds and runs nothing; the process service finds the program on the agent's `PATH`, the one detection read, and a program that is gone reads as missing. A custom command still runs in the user's shell (ADR-0062). The file manager opens through `xdg-open`, the default of `VERDIKT_OPEN_BIN` on Linux, and to reveal a file it opens the folder that holds it, since no Linux file manager every user has selects a file it is given.

Rejected: running the catalog command in the user's shell, as a custom command runs, which needs no shell feature and breaks under a shell that is not one; reading the `.desktop` files of the XDG data folders, which finds Flatpak apps too but parses a format and its `Exec` field codes for each launch, more than the commands a developer already has on the `PATH`; launching through `gtk-launch` or `gio launch`, which need the desktop file's id and give no working directory to a terminal; and selecting the file through the `org.freedesktop.FileManager1` D-Bus interface, which some file managers lack and which needs a D-Bus client in the host.

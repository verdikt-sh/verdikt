---
status: accepted
---

# 0316 — The command is a small launcher that installs nothing else

`verdikt` works by itself in a session of the app. A person who wants it in their own terminal needs a file on their `PATH`.

**What is installed is a shell script of ten lines.** The **Command launcher** names the executable of this copy of the app, the client it carries and its data folder, then hands the words over. The client is part of the app, so an update of the app updates the command, and nothing has to be installed again.

**It goes where the person's terminal already looks.** `~/.local/bin` when their `PATH` has it, else `/usr/local/bin` when it needs no password, else `~/.local/bin`, with the exact line to add shown. The `PATH` is the one of their login shell, not the one the app was started with. Verdikt edits no shell file and asks for no password.

**The second line of the file is a mark.** A file with it is ours: installing again repairs it, removing deletes it. A file without it is a **File in the way**: Verdikt says where it is, and neither replaces nor deletes it. A launcher that names another copy of the app, because the app moved, is a **Moved launcher**, and is repaired in place.

**Each release channel has its own name**: `verdikt`, `verdikt-beta`, `verdikt-test`, `verdikt-dev`. Each speaks to its own app and data, so two of them live side by side. The test and dev channels never use the shared folder.

**It is one line in Settings › General**, which installs, removes or repairs. The command itself does the same: `verdikt command-line install`, which is a question to the person when an agent runs it.

**With the app closed, the command helps and opens it.** Help and completion come from the client. Any other command says Verdikt is not open, with exit code 4. `verdikt app open` starts the app the launcher names and waits until it answers; it is the only command that starts it, since an agent or a script never runs without the app. A copy run from its source is not started: the launcher names no app for it.

**Quitting, moving, updating and showing the window belong to the Electron main process.** The host asks it with one message, `HOST_APP_REQUEST`, and gets one answer, so these commands go through the same gate as every other. Main answers before it quits, so the command ends with its result. A quit the person already accepted in the command is not asked again in the window.

Rejected: a link to the executable in the bundle, which cannot say which data folder to use and breaks without a word when the app moves; editing `.zshrc`, which belongs to the person; an installer that asks for the administrator's password, for a file that needs none; starting the app by itself when a command finds it closed, which would open a window nobody asked for from any script.

---
status: accepted
---

# 0041 — The host asks the main process for a folder, and no path crosses the contract

Adding a repository needs the folder picker of macOS, which Electron offers in the main process alone, while the repository is kept by the host, which must check it is a git repository and keep its root. The technology choices say the contract between the page and the host carries no command and no free path.

**`repo.add` takes no input.** The page asks the host to add a repository; the host asks the main process to open the folder picker over the window, with `HOST_PICK_FOLDER` and a request id, and the main process answers `HOST_FOLDER_PICKED` with the same request id and the folder picked, or `null` when the user cancels. The host then looks for the repository around that folder with git, keeps the root of its main checkout, and answers the page with the repository's id, name and first name, never a path. It is the first exchange the host starts with the main process; every message before went one way. [ADR-0313](0313-a-command-starts-a-session-and-types-in-it-with-no-window.md) adds `repo.addFolder`, which takes a path from a command and is refused to the page.

**The main process opens one dialog at a time.** A pick asked while a dialog is open is answered `null` at once, so the host never waits on a dialog that will not come. A host that loses its parent answers `null` to every pick still waiting.

**The core sees a port.** `FolderPickerPort.pick()` gives a folder or `null`; the host hands `CoreRepoModule.forRoot` the function that talks to the parent, as it hands `CoreDatabaseModule.forSqlite` the one that announces a migration, and the fake adapter answers what a spec tells it.

Rejected: the main process gives the page the path, which sends it to the host through oRPC, a free path in the contract the host would have to trust; and the main process sends the path to the host one way, after which the page learns neither the refusal of a folder outside a repository nor the end of the pick.

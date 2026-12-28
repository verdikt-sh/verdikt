# Account folder

Capability: keeps several accounts of one agent apart on this device, each in a folder of its own.

An agent that can keep its sign-in in a folder it is pointed at gets its accounts from here (ADR-0334). Its module describes its **Folder layout** and gives an `AccountHome`: the program that signs in, the agent's own folder and the environment that points at a folder. `AccountFolderService.accountsOn` answers with `FolderAccountsService`, which reads, signs in, signs out and removes an account, says which environment the agent runs with on it and where its conversations are. `AccountFolderPort` only reads and writes the disk; `AccountFolderService` holds the rules: it refuses a folder outside the accounts of the agent, never writes through a link, and leaves in place what it finds held for real. The folders are made beside the host's database, private to the user.

## Language

**Account folder**:
The folder an agent keeps the settings and the sign-in of one added account in; the own account has none.
_Avoid_: profile, config copy

**Folder layout**:
What one agent says of its account folders: the shared items it links, the ones it copies, the files it merges and the folders that hold conversations.
_Avoid_: template, manifest

**Shared item**:
A file or folder of the agent's own folder that each account folder takes, such as its settings or its skills. The sign-in, the conversations and the prompt history are never one.
_Avoid_: synced setting

**Copied item**:
A **Shared item** an account folder holds as a copy, since the agent refuses to read it through a link.
_Avoid_: snapshot, backup

**Outside sign-in**:
What an agent would use instead of the sign-in of an account, from the shell or its settings: a key, a token, another provider or another address.
_Avoid_: override, credential leak

**Conversations of an account**:
The conversations an agent wrote on one account, kept outside its account folder, so they stay when the account is removed.
_Avoid_: shared projects

# Tool

The scripts of a repo, and those of the user, that Verdikt lists as tools: where they are, what each one says it takes and gives, and whether the user trusts it as it stands (ADR-0287). `ToolService` is the only way in. A tool of this module is a file the user or their team wrote, not a tool an agent comes with, such as Read or Bash, which the session module reads in what the agent reports.

## Language

### Files

**Tool**:
A script of a tools folder, named by its path from that folder without its extension, such as `videos/search`.
_Avoid_: plugin, command, action, agent tool

**Tools folder**:
The folder tools are read from: `.verdikt/tools` in the main checkout of a repo, or in the user's home folder.
_Avoid_: tool directory, toolbox, library

**Project tool**:
A tool of a repo, shared by everyone who works on it, which wins over a personal tool of the same name.
_Avoid_: repo tool, shared tool, team tool

**Personal tool**:
A tool of the user's home folder, there in every repo.
_Avoid_: global tool, user tool, private tool

**Helper**:
A file of a tools folder whose name, or the name of a folder above it, starts with `_`: never a tool, but part of what the user trusts in each tool of its folder and of the folders below.
_Avoid_: module, include, shared file

### What a tool says of itself

**Tool header**:
The first comment of a tool, whose first sentence describes it and whose YAML lines name its inputs, its outputs, its secrets, its confirm and its timeout.
_Avoid_: front matter, manifest, metadata

**Tool input**:
A value a tool asks for in its header, with its type, its default and its limits.
_Avoid_: argument, parameter, option

**Tool output**:
A value a tool says in its header it gives back.
_Avoid_: result, return value

**Confirm**:
The line of a header that has Verdikt ask the user before the tool runs, each time (`true`) or once a task (`once`).
_Avoid_: paid, approval, permission

**Tool problem**:
Why a tool cannot run as it is written: two files of one name, a folder named like a page of Verdikt, or a line of its header Verdikt cannot read. A header with a problem counts as one that asks each time.
_Avoid_: error, warning, invalid tool

### Trust

**Approval text**:
What the user reads and trusts for a tool: its script, followed by each of its helpers under its path.
_Avoid_: bundle, snapshot, combined source

# Tool

The scripts of a repo, and those of the user, that Verdikt lists and runs as tools: where they are, what each one says it takes and gives, whether the user trusts it as it stands, and what each run of one gave (ADR-0287). `ToolService` is the only way in. A tool of this module is a file the user or their team wrote, not a tool an agent comes with, such as Read or Bash, which the session module reads in what the agent reports.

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
A file of a tools folder whose name, or the name of a folder above it, starts with `_`: never a tool, but part of what the user trusts in each tool of its folder and of the folders below. A script beside a tool, whose name the tool or one of its helpers mentions, counts as a helper of that tool, though it stays a tool of its own.
_Avoid_: module, include, shared file

### What a tool says of itself

**Tool header**:
The first comment of a tool, whose first sentence describes it and whose YAML lines name its inputs, its outputs, its secrets, its confirm, its timeout, whether it receives notifications and whether it is a **Trigger tool**.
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

**Offered tool**:
A tool as a flow may run it, read at a commit or in the checkout, with the fingerprint of its **Approval text**, which changes with its script and its helpers.
_Avoid_: available tool, resolved tool, tool version

**Trigger tool**:
A tool Verdikt runs with nobody to ask, to find what an automation may start on: a **Personal tool**, or a **Project tool** for the automations of its repo (ADR-0349). It asks for no **Confirm**, and Verdikt's own runs of it are no **Tool calls**: none is kept nor shown.
_Avoid_: watcher, poller, sensor

**Tool problem**:
Why a tool cannot run as it is written: two files of one name, a folder named like a page of Verdikt, or a line of its header Verdikt cannot read. A header with a problem counts as one that asks each time.
_Avoid_: error, warning, invalid tool

### Writing a tool

**Tool conversation**:
A conversation with an agent that writes or changes one tool, in the main checkout of its repo or in `~/.verdikt` for a personal tool, with its request and its session. It is a [Flow conversation](../flow/GLOSSARY.md) but for what it writes: kept in the same table, always Personal, in no list of tasks (ADR-0259).
_Avoid_: tool session, tool chat, edit session

**Tool guide**:
The text that says how a tool is written, and when to use the **Tool command** for it: the agent is told it in each **Tool conversation**, and the user reads it on New tool.
_Avoid_: documentation, instructions, template

### Finding events

**Found event**:
One change a **Trigger tool** found, known by an id that names the change and not the thing it happened to, with a title and, when the tool says so, its time, who acted and the fields its header names. The same change has the same id at each run.
_Avoid_: item, notification, occurrence

**Trigger answer**:
What one run of a **Trigger tool** by Verdikt came to: its **Found events** with the account its key belongs to, or why there are none. It tells apart a key that was refused, a service that is down, an answer Verdikt cannot read, a run Verdikt cut short as it closed, and a tool that did not run because it is missing, changed, not trusted or lacks a secret.
_Avoid_: tool result, poll result, response

### Trust

**Approval text**:
What the user reads and trusts for a tool: its script under its file name, followed by each of its helpers under its path, and by the name of each `node_modules` it can load from, whose content is not shown.
_Avoid_: bundle, snapshot, combined source

**Held trust**:
The trust the user gives a tool for as long as an agent edits it in one task, over its next versions there: it is gone once one names a secret more or weakens its **Confirm**, the task turns off, the user revokes the folder's trust or Verdikt quits. One given to an agent counts for the person's own runs beside a **Tool conversation** too, while a person who trusts and runs the tool there gives one to their own next runs alone (ADR-0297).
_Avoid_: session trust, temporary trust, auto-trust

**Left out**:
Said of a tool the user did not trust when a task started, and chose to start without: no agent and no step of that task can run it, until a later flow started there uses it.
_Avoid_: blocked, disabled, excluded

### Running a tool

**Tool call**:
One run of a tool, from the moment it is asked for: who asked, the values, what it printed and how it ended. The 100 latest of each tool are kept, with every secret masked and the values that held one marked.
_Avoid_: execution, job, invocation

**Caller**:
Who asks for a tool call: a person, an agent in its session, a step of a flow, whose script may call one too, or a **Notification** sent to a **Notifier tool**, which asks nobody anything (ADR-0336).
_Avoid_: author, requester, source

**Tool command**:
What an agent or a script of a flow types to find, read and run tools: `"$VERDIKT_COMMAND" tool`, or `verdikt tool`, and its words. Its **Caller** comes from the token of the session or of the step, never from a word, and it answers no **Tool question** (ADR-0307, ADR-0311).
_Avoid_: tool CLI, tool API

**Tool gate**:
What says, before a tool call starts, whether it runs, is refused or must first ask the user something. In a flow with a [Tool trust](../flow/GLOSSARY.md), it does not ask about the trust of a project tool; an agent still confirms with the stricter of the **Confirm** at launch and the one now, a step only when it says `confirm: true` (ADR-0306).
_Avoid_: guard, policy, permission check

**Tool question**:
What Verdikt asks the user before a tool call of an agent or of a step can start: to trust the tool, to let it run, or for a secret it misses. It shows one version of the tool, and an answer counts for that version only.
_Avoid_: prompt, approval request, dialog

**Given values**:
What a caller passes to a tool: a value for each **Tool input**, or a plain list for a tool that declares none.
_Avoid_: payload, params

**Tool ending**:
How a tool call ended: its exit code, a signal, its time limit, a stop, Verdikt closing, a script that never started or a refusal.
_Avoid_: outcome, exit reason

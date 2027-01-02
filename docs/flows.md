# Flows

A flow plays its steps in one task, one after another unless a step says [where it goes](#where-a-step-goes). Most steps call a skill, which [an agent](#the-agent-of-a-step) runs in a session of its own. The others are:

- [`run:`](#a-script-step), which runs a script of the repo;
- [`tool:`](#a-tool-step), which runs a tool of `.verdikt/tools`;
- [`ask:`](#ask-or-wait-for-your-approval), which asks you a question;
- [`choose:`](#choose-a-variant), which keeps one of several variants of a step, and `merge:`, which brings all their work together;
- [`flow:`](#run-another-flow-flow), which runs another flow;
- [`workflow:`](#run-a-claude-code-workflow-workflow), which runs a Claude Code workflow.

You start a flow by typing its token, `/<name>`, in the New task bar, followed by the text of the flow: each skill step receives it, unless the step names its own text with `args`.

## Where a flow lives

A flow is one YAML file, ending in `.yaml` or `.yml`; its file name is its name, and cannot hold a space.

| Flow     | File                                | Shared with                  |
| -------- | ----------------------------------- | ---------------------------- |
| Project  | `<repo>/.verdikt/flows/<name>.yaml` | everyone who clones the repo |
| Personal | `~/.verdikt/flows/<name>.yaml`      | only you, in every repo      |

Keep one file per name: when both `<name>.yaml` and `<name>.yml` exist, the flow cannot start until you remove one. A personal flow wins over a project flow of the same name. Verdikt never writes a flow's text itself: change one [with an agent](#write-or-change-a-flow-with-an-agent) or in its file, and share it through a pull request.

### Write or change a flow with an agent

**New flow**, on the Flows page, starts a flow from nothing. Choose where it is saved: **A repository** (its `.verdikt/flows/`, and which repository when you have several) or **Personal** (your `~/.verdikt/flows/`, offered in all your repositories, with no repository needed). Give it a name, start it empty or, when that place has flows, from a copy of one, and say what it should do. **Ask Claude**, or the name of the agent that writes it, opens the page where that agent edits the flow. **Or write it yourself**: **Open an empty file** creates the empty file and opens it in your editor.

**Edit with Claude**, on the page of a project or a personal flow, asks what should change. The button names the agent that does it: the one chosen in New task when it can run the `verdikt` command in its session, or else the first one found that can. Claude, Codex and Grok can. When several can, a menu beside the button picks another; when none can, no button is shown and you write the file yourself. The page then keeps the conversation with the agent on the left, its questions and permission requests included, and the graph of the flow on the right, with the steps added, changed and removed since your request. The agent works in your checkout, on the branch it is on, or in `~/.verdikt` for a personal flow, and checks its file with `"$VERDIKT_COMMAND" flow check <name>` until it passes. Nothing is pushed. When Verdikt cannot read a flow, its page shows the line at fault with **Fix with Claude**.

Each request opens a conversation of its own, listed under **Flow conversations** at the bottom of the sidebar, never among your tasks. Archive one when you are done with it, and bring it back from **Archived**. A flow conversation never goes to your organisation's server.

**Delete this flow…**, in the "…" menu of a flow, lists the files it deletes, the flow and the scripts only it runs, and archives the conversation that wrote it: it is offered for a personal flow, and for a project flow until it is committed. If the flow was edited since the list was shown, it deletes nothing. In a repo with no remote, it deletes the flow only. The runs it played stay readable.

### Your local copy of a flow

Verdikt reads the flows and skills of a repository on the main branch of its remote, as of the last `git fetch`: the branch `origin/HEAD` names, or else `origin/main`, then `origin/master`. When the remote has branches but none of these, Verdikt says that the main branch was not found and shows the flows of your checkout instead: run `git remote set-head origin <branch>` in the repository to name it. **Start from**, in **New task**, picks another branch of that repository, on the remote or on your computer: its committed flows, scripts and skills are then the ones offered, and the worktree of the task starts from it. Verdikt remembers the choice for each repository. It also reads the flows of your checkout, and marks in the list what differs:

- **New**: the flow is only on this computer. A flow the main branch dropped since your checkout left it gets no mark;
- **local changes**: the flow, or a script, a tool or a skill it runs, was changed or deleted on this computer; **Run from** picks the version to launch, in a new task, in a session added to a task or in another A/B;
- **Deleted locally**: you deleted the flow, and it still runs from the main branch until you push. A checkout that is only behind the main branch does not get this mark.

A local flow launches without a commit: Verdikt puts the scripts it runs into the task's worktree, and keeps the skills it calls for the run. The header of a step names the version of the skill it runs by the first characters of its digest.

**Discard local changes**, on the page of a flow, lists each file it puts back to the main branch or deletes, and touches no other. A file edited since the list was shown stays, and Verdikt says so. It also leaves the files marked **left as is**: those of a skill the flow only may run, those git ignores, those reached through a link, and those only the main branch changed.

### Run in your checkout, with no worktree

Each task a flow starts gets a worktree and a branch of its own. A flow that says `task: false`, at its top level, runs in your checkout of the repository instead, on the branch it is on:

```yaml
description: Tidy the changelog.
task: false # no worktree and no branch: the steps work on your own files

steps:
  - skill: tidy-changelog
```

Its launch is a task like any other in the sidebar, with an icon that tells it works in your checkout, and the New task form and the flow's page say it too. Verdikt runs no `launch` nor `teardown` script for it, writes no task folder, and archiving or restoring the task leaves the folder as it is. A step with [variants](#choose-a-variant) or [lanes](#lanes-in-their-own-worktree) needs a worktree, and fails in such a flow. Started in a task that already exists, or called by a `flow:` step, the flow runs where that task works.

## Example

```yaml
# .verdikt/flows/ship.yaml, started with: /ship add rate limiting to the API
description: Plan, build and review a change.

# Defaults for every step. Each is optional; without it, the New task bar's choice applies.
model: sonnet
effort: medium
permissions: accept-edits # default, ask, accept-edits, auto or full-access

steps:
  - skill: plan # waits for you: the next step starts when you click Next step
    model: opus # a step's own model or effort wins over the flow's

  - skill: implement
    id: build # names the step; without it, the step is named after its skill
    then: goes-on # goes on by itself once the step is done
    effort: high # low, medium, high, xhigh, max, or another level the model has

  - skill: code-review
    args: focus on $ARGUMENTS # the step's own text; $ARGUMENTS stands for the flow's text
```

A `skill:` step names a skill the repo offers: a project skill, or one of yours. A flow whose step names a missing skill stays listed in the Flows tab with its problem, and cannot start.

The skill that runs is the one the flow's page shows: the repo's for a project flow, even when you have a personal skill of the same name, and yours first for a personal flow. Verdikt keeps the whole folder of each skill as the flow starts, so an edit made during the run changes none of its steps. Claude Code shows such a skill in its terminal as `/verdikt-flow:<skill>`.

### A skill picked at launch

An input of `type: skill` lets whoever launches the flow pick the skill a step runs:

```yaml
inputs:
  skill:
    type: skill
    label: Skill to run
    required: true

steps:
  - skill: ${{ inputs.skill }}
    id: work
    args: Go.
```

The New task form shows a menu with a search: the skills of the repo at the branch chosen under the form, then your own, even for a project flow. When the repo and you have a skill of the same name, both are listed, each under its title, and the one you pick runs. Before the launch, the list of steps shows the step as **Skill you pick**.

The skill picked is kept with the run like a skill written in the file: an edit made after the launch changes nothing. **Run again** counts its step as changed once that skill was edited. Typed after `/<name>`, a skill is its name alone, looked for where the flow looks for its skills, then among yours. The `default:` of a project flow is a skill of the repo.

The flow stays listed with its problem when the step has no `id:`, when the input does not exist, is not of `type: skill`, has neither `required: true` nor a `default:`, or defaults to a skill that is not offered: `Step 1 runs ${{ inputs.skill }}, but the input "skill" is not of type: skill.` The type mixes with no other one and takes no `secret: true`, and `skill:` takes no other reference. A flow that asks for a skill cannot be called by a `flow:` step. The start is refused when another step of the run already runs a different skill of the same name.

## What a step receives

A skill step starts with `/<skill>` followed by its text:

- without `args`, the text of the flow, as typed after `/<name>`;
- with `args`, that text instead. Each `$ARGUMENTS` in it is replaced by the text of the flow, so `args: focus on $ARGUMENTS` started with `/ship add rate limiting` gives `/code-review focus on add rate limiting`. When the flow was started with no text, each `$ARGUMENTS` is dropped with the spaces around it.

`args` holds at least one character besides spaces; a flow whose `args` is empty or not text stays listed with its problem. The flow strip shows the next step's skill and the start of its `args`, and the whole prompt on hover; the flow's page in the Flows tab shows each step's `args` under its skill.

## The agent of a step

A step with no `agent:` runs with your default agent. `agent:` names one for the step.

```yaml
steps:
  - skill: plan
  - skill: implement
    agent: codex # runs this step with Codex; grok runs it with Grok
  - skill: code-review # no agent: the default one again
```

The default agent is the one of your device: Claude Code when it is installed, or else the first agent Verdikt finds. With several agents installed, **Settings > Agents** offers **Default agent** to pick another one. The agent chosen in New task or New session changes nothing here: that choice is for a prompt that starts no flow. An [automation](#run-a-flow-on-a-schedule-automations) can give these steps an agent of its own. A run keeps the agents it started with, even when you change the default one while it plays.

The same flow can then play with another agent on another device. Name the agent when the step needs that one: a named agent that is not installed is asked for before the start, and never replaced.

A `model:` belongs to one agent. When a flow asks for `opus` and Codex plays its steps, they run with your default model for Codex, and New task says so before you launch. The flow's page shows the model that will run. An `effort:` the model does not have becomes the nearest one it has.

`agent:` takes `claude`, `codex` or `grok`. A step that names another agent is checked when the flow is read: it stays listed with its problem, and cannot start, when

- the agent is unknown, ``Unknown agent `codx`. Did you mean `codex`? Agents: claude, codex, grok.``;
- it is a script step, which has no agent;
- it says `session: reuse` or `fork` after a step that runs with another agent.

What a step can ask of each agent:

|                           | Claude | Codex | Grok                                    |
| ------------------------- | ------ | ----- | --------------------------------------- |
| `mcp:`                    | yes    | yes   | yes, once you trusted a folder for it   |
| `session: reuse` / `fork` | yes    | yes   | in the same folder and the same sandbox |
| `budget:` in `tokens`     | yes    | yes   | no, `minutes` alone                     |
| `workflow:`               | yes    | no    | no                                      |

A step that names an agent takes its own `model:`, or the flow's when it is a model of that agent, or else that agent's default model. Its agent's command is required like a command of `requires:`: the question at Start names it when it is missing, with those of the items of a `foreach:` list that is known by then, and the one of a `merge:` step, which resolves its conflicts.

A variant names its own agent with an `agent` field on its item, beside `skill`, `model` and `effort`: the same skill can run with Claude, with Codex and with Grok, and a `choose:` step picks between them. The variant then takes its item's `model`, or its agent's default model. An item's agent is read when the variant starts, not when the flow is: an unknown agent, another one than the step's when the step has `session: reuse` or `fork`, or one whose command is missing fails that variant.

```yaml
- skill: implement
  foreach: |
    [{ "label": "claude" }, { "label": "codex", "agent": "codex" }]
```

The task view shows the agent of each session step, and the sidebar shows its icon at the right of the step.

A step plays in a session of its own whatever its agent: you read what the agent does in its terminal, answer what it asks, and can talk to it again once the step is over. Codex and Grok get the instruction of the step and the outputs it declares like Claude, record each output with `verdikt output`, and end the step with the done marker. A step whose agent asks something waits for you, so give a step that must run alone `permissions: auto`, or `full-access`, which never asks.

A Codex or Grok step reads the `SKILL.md` of its skill as it was when the flow started, and does not start when the skill has none. With Codex, it uses the tools of the servers its `mcp:` names without asking, the ones that write included.

In a locked task folder, Codex writes elsewhere in the worktree, but only reads in Ask, and asks for nothing the lock refuses. Grok writes nothing at all.

Some steps cannot start as they are. The step then fails with what to do, and you retry it once it is done:

- **The folder**: Codex and Grok ask whether you trust a folder before they start, and a step waits for no such question. Answer it once in the main folder of the repository, with `codex` or `grok --trust` in a terminal: the worktrees of the repository follow. Do it only for a repository you trust, since the agent then loads the instructions, the hooks and the MCP servers of the project.
- **The sign-in**: Codex and Grok show a sign-in screen when they are signed out. Run `codex login` or `grok login` in a terminal, then retry the step.
- **An agent that does not answer**: when Codex or Grok does not say in time what a step needs to know before it starts, retry the step.
- **A Codex conversation of an earlier version of Verdikt**: a step cannot go on from it. Retry the step, or start the flow again when the step says `session: reuse` or `fork`.
- **The MCP servers of Grok**: it reads them only in a folder you trust. Verdikt writes the ones of a step in `~/.grok/workspaces/verdikt`, and never trusts it for you: the first time, run `cd ~/.grok/workspaces/verdikt && grok --trust` in a terminal, close Grok, then retry the step. A conversation takes servers only when it had some from its start: with `session: reuse` or `fork`, give the step the conversation starts in an `mcp:` too.
- **The folder and the sandbox of a Grok conversation** never change. A step that plays in another folder, such as an item with a worktree of its own, or in another sandbox, needs `session: new`.
- **The hooks**: Verdikt learns that a step is done from hooks it gives the agent. When it could not set them up, the step does not start, since it would never end.

## The conversation of a step

Each skill step has its own session in the task. `session:` says which conversation that session starts with:

```yaml
steps:
  - skill: code-review
  - skill: fix-review
    session: reuse # goes on in the conversation of the review
  - skill: write-tests
    session: fork # goes on from a copy of it
  - skill: summary # session: new, the default: a fresh conversation
```

- `new`, the default: a fresh conversation. The step knows nothing of what the earlier ones said.
- `reuse`: the same conversation goes on. The step has read all that was said in it, and adds to it.
- `fork`: the step starts from a copy of the conversation, and what it adds stays in its copy: the earlier conversation does not change.

`reuse` and `fork` go on from the step that ran right before in the run, which, with [`next:`](#where-a-step-goes), is not always the one above it in the file. That step's session turns off when the new one starts. The model and effort stay the step's own.

The flow stays listed with its problem, and cannot start, when a `reuse` or `fork` step has no conversation to go on from:

- it is the first step, `Step 1 has session: reuse, but no step runs before it to go on from.`;
- a step other than a `skill:` one may run right before it, `Step 3 has session: fork, but step 2, a run: step, may run right before it and has no conversation.`;
- its agent cannot go on from a conversation, or is not the agent of the step before (see [The agent of a step](#the-agent-of-a-step)).

Only a `skill:` step takes `session:`. With [`foreach:`](#one-step-for-each-item), every item goes on from the step before the `foreach:` step, not from the item before; items that play in [their own worktrees](#lanes-in-their-own-worktree) take neither `reuse` nor `fork`.

## MCP servers

`mcp:` gives the agent of a skill step the tools of the MCP servers it names, for that step only:

```yaml
steps:
  - skill: triage
    mcp: [linear, sentry]
  - skill: implement # gets neither
```

The servers are declared once, by name, in `.verdikt/mcp.yaml` of the repo:

```yaml
servers:
  linear:
    url: https://mcp.linear.app/mcp # a remote server, you sign in to it
  sentry:
    command: npx # a local server, started on your machine
    args: ["-y", "@sentry/mcp-server"]
    secrets: [SENTRY_ACCESS_TOKEN]
```

A server has a `url:` or a `command:`, not both. A `url:` is `https://`, or `http://` on this machine only, and takes no `args:` nor `secrets:`. A name holds letters, digits, `-` and `_`, 64 at most. The repo's file is shared with everyone through Git. For yourself only, declare servers the same way in `~/.verdikt/mcp.yaml`: they are offered to the flows of every repo, on this device. When both files declare a name, the repo's server wins. A project flow reads the repo's file at the base commit, like the flow itself.

[The question at Start](#the-question-at-start), before anything runs, also covers these servers:

- a local server's command is shown for you to trust like a script, and asked again once its command, `args:` or `secrets:` change;
- a missing secret is named, as for a [script step](#secrets);
- a remote server you are not signed in to has a **Sign in** button, which opens your browser. Verdikt waits up to five minutes for you to finish. The sign-in stays on this device, for the next starts too.

The declarations are frozen with the run: editing an `mcp.yaml` does not change a run under way. A local server runs in the task's worktree while the step's session needs it, and stops with the step. The agent reaches every server through Verdikt, so it never gets a server's secrets or your sign-in.

A step that names a server no file declares keeps the flow listed with its problem, `Step 1 gives the agent the MCP server jira, which neither .verdikt/mcp.yaml nor ~/.verdikt/mcp.yaml declares. Add it to .verdikt/mcp.yaml.`, and it cannot start. Only a `skill:` step takes `mcp:`. A personal flow may find its servers in one repo and not in another: the Flows page then says `Not ready in <repo>`, its page says why, and New task refuses it in that repo only.

## Inputs

A flow can name the values it takes with `inputs:`, each with its type:

```yaml
# started with: /ship https://github.com/acme/api/issues/482
inputs:
  issue:
    type: [url, text] # the first type the value is, here a URL, else one line of text
    required: true
    suggest: ./scripts/issues.sh # offers values while you type, see below
  base:
    type: branch
    default: main

steps:
  - skill: implement
    args: fix ${{ inputs.issue }} on top of ${{ inputs.base }}
```

The types are `prompt`, `text`, `number` (with `min:` and `max:`, which the New task form says under the field), `switch`, `date`, `choice` (with its `options:`, and `many: true` to take several, comma-separated), `list`, `path`, `member`, `model`, `file`, `branch`, `url` and [`skill`](#a-skill-picked-at-launch). An input also takes `label:`, `description:`, `default:` and `secret: true`, which hides its value in the flow run and the task title; the steps still receive it, and a skill step's session shows the prompt it was given. Verdikt stores the run with `••••` in place of a secret input's value, and of each item a `foreach:` reads from it, and keeps the value itself in the keychain as long as the run exists, so **Restart**, **Run again** and a step test still have it; deleting the run forgets it. On a Linux without a keyring the value goes to `~/.config/verdikt/flow-run-inputs.json`, readable by you only (`0600`), and Settings › Secrets says so. `arguments` is not an input name: it is the text after `/<name>`.

A value holds 100,000 characters at most. The text after `/<name>` fills the first input; the others take their default. A required input with no value, or a value of none of its types, refuses the start with its reason, `/ship needs its issue: type it after /ship.`, and keeps your prompt. The task is titled `/<name>` and the first input's value, `/ship https://github.com/acme/api/issues/482`, or `/<name>` alone when that input is secret.

### The text of the flow, in the form

A flow with no `inputs:` still needs the text its steps work on when one of them takes it: a skill step with no `args`, or whose `args` holds `$ARGUMENTS`, a `workflow:` step whose `args` holds it, or a `flow:` step that gives its flow no text. The New task form then asks **What should it work on?** and names those steps, and starts nothing without an answer. A project flow no step of which takes that text, and that has no input, asks for nothing and starts from the list; a personal one still asks for its repository.

### Skills in a field

In a `prompt` input and in the text of the flow, typing `/` lists the skills to insert: those of the repo at the branch chosen under the form, then your own. They are the skills of the agent that plays the steps, called its way (`$name` for Codex): the agent of the automation when it has one, else the default agent when it plays a step, else the first agent the flow names. An input of `type: skill` always lists the skills Verdikt can freeze, those of the repo and of Claude Code. The other types and a `secret: true` input have no such list. A skill named in a value is not frozen with the run: the session reads it as it is when the step runs.

### The title of the task

`title:`, at the top level of the flow, titles the task that starts on it:

```yaml
title: "Fix #${{ inputs.issue }} on ${{ inputs.base }}"
```

Put it in quotes: YAML reads what follows ` #` as a comment, so `title: Fix #${{ inputs.issue }}` without them is just `Fix`. It takes text and `${{ inputs.<name> }}`, nothing else, since the task is titled before any step runs. Any other reference, `$ARGUMENTS`, an input the flow lacks or a secret one keeps the flow listed with its problem, at the line of `title:`. An input with no value is left out, and a title with nothing left in it falls back to the one above. The title is one line, cut at 120 characters; when a task of the sidebar already has it, a number is added, `Fix #482 on main (2)`; archived tasks do not count. No agent is asked for a short title, which would replace it. A flow added to a task that exists, or called by a `flow:` step, leaves the task's title as it is.

### What `task.md` tells

A task launched with a flow opens at once on its page, which says **Creating the worktree…**, then goes to the first step by itself once there is one, unless you went elsewhere meanwhile. When the launch is refused, you come back to New task with what you had filled in.

The `task.md` of the task tells the launch: its title, the command, the branch it started from, the inputs you filled in and the steps, each with its type and the script or skill it runs. An empty input is left out, and a secret one shows `••••`. Verdikt keeps that text, so a worktree made again after a failure or a restore gets the same one. A task launched with **No flow** keeps your prompt in `task.md`.

### The labels of the task

`labels:`, at the top level of the flow, writes labels on its task, so its cost can be found by client, by project or by anything else:

```yaml
inputs:
  client:
    type: text
    required: false
labels:
  client: ${{ inputs.client }}
  project: reports
  urgent:
```

Each line is a key and its value, and a key alone, as `urgent:` here, is a label without a value. A value is a text, one `${{ inputs.<name> }}` or one `${{ steps.<id>.outputs.<key> }}`, whole. A step can therefore find the client by itself:

```yaml
labels:
  client: ${{ steps.identify.outputs.client }}
steps:
  - skill: identify
    outputs:
      client: { type: text, required: true }
    then: goes-on
  - skill: answer
```

The label of a step arrives when the step ends well, and the cost the task already has follows it. An input with no value writes no label. A label a flow, a step or an agent sets replaces the value the task has, as one a person sets does: the last one written wins. What you change after a step ended stays, unless that step plays again. A flow whose file writes a value, such as `project: reports`, does not start in a task that has another one: Verdikt says so and offers to start it in a new task. When the value comes from an input, an input nobody filled takes the value of the task: the New session page shows it, filled in. Another value typed there or after `/<name>` changes the label of the whole task, its costs included, once you confirm it; one given by `verdikt session new` or an agent changes it with no question. Running the flow again never changes a label the task has: an input takes the value the task has now, once you confirm it, or the flow starts in a new task with what the run was given. A secret input is the exception: the New task page opens with the rest filled in, and you type the secret again. The `verdikt` command says which value it used. A step is refused an output that cannot be the value of its label, and told why. The labels of a flow called by a `flow:` step are not read: those of the flow that calls it count.

A key starts with a letter and holds letters, digits, `-`, `_` and `.`, 40 characters at most; it is written in lower case. A value is one line of 80 characters at most. Put a number that must keep its zeros in quotes: YAML reads `1.10` as `1.1`. Text around a reference, an input or an output the flow lacks, or a secret one keeps the flow listed with its problem, at the line of the label.

An agent, or a script of a step, sets a label on its own task with `verdikt label set client=acme`, which says the value it replaced ([every command](commands.md)). `"$VERDIKT_COMMAND" label client=acme` does the same.

### References

In a step's `args`, `${{ inputs.<name> }}` stands for an input's value, `${{ inputs.<name>.type }}` for the type it was read as, and `${{ steps.<id>.outputs.<key> }}` for an output of an earlier step (see [Step outputs](#step-outputs)). An output is not pasted into the prompt: the reference becomes `[steps.<id>.outputs.<key>]`, and the value follows the prompt in a labelled `<output step="<id>" key="<key>">` block, as data a script wrote, not instructions. A reference to an input the flow lacks, to a step that is not before this one, or to an output that step does not declare keeps the flow listed with its problem, such as `Step 2 reads ${{ inputs.isue }}, but the flow has no input "isue".` A `run:` path takes no reference: a script reads its inputs on stdin.

### Suggest

An input with `suggest: ./<path>` names a script that offers values: a click in the field, or `↓`, opens the list, typing filters it, and Enter takes the highlighted value without launching the flow. The script gets one JSON object on stdin, `{"query": "<what you typed>", "flow": "<name>", "input": "<name>"}`, and prints a JSON list on stdout, `[{"value": "NW-482", "label": "NW-482 Rate limits", "url": "https://…"}]`; `label` is what the list shows and defaults to the value, and a `url` other than `https:` is dropped. Verdikt keeps 50 values, gives the script 5 seconds and 1 MB of output, and runs one at a time per input: a newer query stops the one before. It runs in the repo's main checkout, only when the file there is the version at the base commit and you trusted that version, as for a step script: [the question at Start](#the-question-at-start) asks about it with the scripts of the steps, so one answer covers the flow, and until then the form says that values come once you approve its scripts; a personal script is yours and runs at once. A `secret: true` input offers none. The values only help: you may type any other one, unless the input sets `strict: true`.

## Step ids

Each step has an id, which names it within its flow and in the record of each run. Write it with `id:`, for instance `id: build`; an id holds at least one character, no space, and does not start with `__`. A step without `id:` takes its skill as its id, or, when another step already has that id, the skill followed by `-2`, `-3` and on until the id is free, the ids written in the file being taken first: two `implement` steps without `id:` are `implement` and `implement-2`. Two steps with the same `id:` keep the flow listed with the problem `Step 3 has the id "build" of step 1.`, and it cannot start. A `tool:` step takes the last part of the name of its tool: `clients/find` gives `find`. The ids are fixed when the flow starts, with the rest of its settings.

A file that is not valid YAML, or holds a key the format does not have (a misspelt `stpes`, say), stays listed with its problem and cannot start. Its page in the Flows tab shows the file, the line and the lines around it, with the faulty part underlined; fix the file and the flow comes back on its own.

## A script step

A step can run a script of the repo instead of a skill, with no session:

```yaml
requires: [jq, gh] # commands the flow's scripts call, looked for before the flow starts

steps:
  - skill: implement
    then: goes-on

  - run: ./scripts/check.sh # relative to the folder the flow comes from
    id: check # without it, the step is named after the file: check
    timeout: 5m # 90s, 10m or 2h, from 1s to 24h; 10m when unset
```

`requires:` is one list, at the top level of the flow, of the commands its scripts call: the start checks the flow as a whole, so a step has no `requires:` of its own, and a flow that gives one to a step stays listed with its problem.

The path starts with `./`, is relative and holds no `..`: it is read from the repo's root for a project flow, and from `~/.verdikt` for a personal one. It names a regular file that exists; a missing file, a symbolic link or a folder keeps the flow listed with its problem, such as `Step 2 runs ./scripts/check.sh, which does not exist.` A script step has no `then:`: it always goes on by itself. A flow may start with a script step: the task and its worktree are created with no session, the step waits for the worktree's `launch` to end, and the page opens the step's log. In a task that already exists, a script step also waits while `launch` runs, asks for your trust or was refused, and its page asks; a `launch` that already ran does not hold it, even when it failed.

The script is frozen when the flow starts: Verdikt keeps its bytes, read at the commit of the branch the task starts from for a project flow, or in the task's worktree when the flow starts in a task that already exists. When the run reaches the step, it reads the file again in the task's worktree; if it changed or is gone, the step does not run and shows the diff. A project script runs only once you trusted that version, as `launch` does: the question at Start asks for it, and a version still untrusted when the step comes fails the step without asking. A personal script is yours and runs at once. The script runs as you, with the network, in the task's worktree, through the interpreter its shebang names, from a private copy of the frozen bytes that Verdikt removes once it ends: `$0` is that copy, so a script reaches its own folder through `VERDIKT_FLOW_DIR`. It receives:

- on stdin, one JSON object: `{"inputs": {"arguments": "<text of the flow>", "<input>": {"value", "type"}}, "steps": {"<step id>": {"outputs": {…}}}, "task": {"id", "branch", "worktree", "repo"}}`, where `inputs` holds each input that has a value and `steps` every step of the run before it, plus `"item"` when the script plays an item of a [`foreach:` step](#one-step-for-each-item);
- in its environment, `VERDIKT_INPUT_ARGUMENTS` (the text of the flow), `VERDIKT_FLOW_DIR` (the folder its path is read from), `VERDIKT_PORT` (the base port of the task) and `VERDIKT_STEP_RUN_ID`.

### Secrets

A script step lists the secrets its script reads, by name, under `secrets:`; it receives those, and only those, as environment variables when it starts:

```yaml
- run: ./scripts/notify.sh
  secrets: [SLACK_BOT_TOKEN]
```

A name is made of capital letters, digits and `_`, and does not start with a digit. A skill step has no `secrets:`: an agent never receives a secret, and a flow that gives one to a skill step stays listed with its problem. A secret cannot replace a `VERDIKT_*` variable.

Settings › Secrets sets, replaces and deletes them; it lists their names, never their values. They are kept on this device only, encrypted by the keychain, and are never sent to the organisation's server. A secret may be kept for some flows only. On a Linux without a keyring, Verdikt keeps none until you agree to keep them in `~/.config/verdikt/secrets.env`, in plain text, readable by you only (`0600`). A value shorter than 8 characters is refused: it could not be masked.

Verdikt looks a secret up on this device, then in the environment of your login shell, which agents see too. A missing secret is named before the flow starts, and the flow does not start; a step that reaches a secret deleted since, ends without running and its log says where to add it. A replaced secret reaches the next script that starts.

What a script prints, the step outputs it records, the arguments and items of a run's steps and the conversations Verdikt sends to the server show a secret, or a secret input of 8 characters or more, as `•••• NAME`, with its JSON, URL and base64 forms and the values it had before it was replaced, the longest first. Masking is a best effort: a script that prints a secret cut in pieces, or transformed otherwise, still shows it. A value shorter than 8 characters is not masked there, since it could match any text: a script or a tool that prints one shows it. Only a secret input, the `.env` of the project or your login shell can hold one, and the values Verdikt stores with a run or a tool call hide a secret input of any length.

### Step outputs

Any step can hand values to the steps after it. A script records each one with `"$VERDIKT_COMMAND" output key=value`, and the later scripts read it on stdin in `steps.<id>.outputs`:

```sh
# scripts/open-pr.sh, the step with id: open-pr
url=$(gh pr create --fill)
"$VERDIKT_COMMAND" output pr_url="$url"
```

```sh
# a later script step
pr_url=$(jq -r '.steps["open-pr"].outputs.pr_url')
echo "Review $pr_url"
```

A skill step records its outputs the same way, from its session: the agent is told the command and the outputs its step declares. A later skill step reads them through [references](#references) in its `args`.

A step may declare its outputs with `outputs:`, each with its type, `url`, `text`, `file` or `summary`, `required: true` when the step must record it, and `secret: true` to hide it on screen:

```yaml
- skill: open-pr
  outputs:
    pr_url: { type: url, required: true }
```

A step that declares outputs refuses any other key; one that declares none takes any key. A key is made of letters, digits and `_`, does not start with a digit and holds 64 characters at most; a value holds 64 KiB at most; a step records 100 keys at most, and writing a key again keeps its last value. The command prints why it refused a value and exits 1. From a session that plays no step of a flow, it answers `Only a step of a flow records outputs: this session runs none.`

A step whose session or script ends without a required output does not finish: its flow waits, and the task shows `pr_url missing` above the conversation or the log, instead of Next step. **Rerun the step** plays it again, a new session for a skill step or its script again, as the same step and round; **Enter the value** records the output by hand, and the next step starts once nothing is missing.

Exit code 0 starts the next step, unless a required output is missing. Any other ending fails the step and stops the flow, which waits for you (see [When a step fails](#when-a-step-fails)): an exit code, a signal, its time limit, a script changed or not trusted, or a task whose worktree could not be created. A script cut by the task turning off, or by Verdikt quitting, did not fail: its step reads `was stopped`, with **Retry** and **Skip**. The flow strip opens the step's page while it runs: a read-only log, streamed line by line, and how the step ended; a script that exits 127 also shows the command it could not find, when its shell named it, and the `PATH` it ran with.

#### Outputs on the task

Each output a step declares and records shows as a chip on the task, unless it is `secret: true`: the outputs of the run's last play of each step, in the flow's order, under the task's title (four at most, the rest behind `+N`), under the step in the flow's list of steps, in the panel of its node in the graph, and, for your own tasks, on the Board card (two at most). A chip shows the output's value, cut to 32 characters: the host and path of a `url`, the file name of a `file`, the first line of a `text`, or, when that text is JSON, the output's name and its size, as `runs · 9 items` or `report · 3 fields`. A chip whose value is an `http:` or `https:` link opens it on a click; pointing at a chip, or ↵ on it, opens its details, with **Copy** and, for a link, **Open link**. A chip with no link opens its details on a click too. The details lay JSON out over several lines and show the first six lines of a long value; **Show more** opens the rest, which scrolls. `show: false` keeps an output off the task's header and the Board, still under its step and in the graph.

An output with `refresh: ./<path>` names a script that tells what the value stands for now, such as the state of a pull request:

```yaml
- skill: open-pr
  outputs:
    pr_url: { type: url, required: true, refresh: ./scripts/pr-status.sh }
```

The script gets one JSON object on stdin, `{"value": "<the output's value>"}`, runs in the task's worktree with no environment of Verdikt's, and prints one JSON object on stdout:

```json
{
  "label": "#482",
  "state": "Open",
  "tone": "ok",
  "checks": { "passed": 12, "running": 1, "failed": 0 },
  "rows": [{ "label": "Review", "value": "Approved", "tone": "ok" }]
}
```

`label` is required and replaces the value on the chip; `state` and `checks` are optional; `tone` is `ok`, `warn`, `bad` or `neutral` (the default) and colours the state, always with its word next to it; `rows` (20 at most, each with a `label`, an optional `value` and `tone`) fill the chip's details. Verdikt plays it when the task opens, every minute while the task is on screen, and again when you point at a chip or open it after 30 seconds; the Board shows the last state the task read. It gives the script 10 seconds and 16 KB of output, and runs one at a time per output. The script is frozen at Start with the step scripts and asked about with them: it runs only while the version in the worktree is the one the run started with and you trusted it, as for a step script. A script that fails, runs too long, prints too much or prints what Verdikt cannot read keeps the chip on its last state, greyed, with why. A `secret: true` output takes no `refresh:`.

### The question at Start

Before a flow starts, Verdikt asks once, in one dialog, about everything it would refuse later: the repository's `.verdikt/launch.sh`, which prepares the worktree, when the flow starts a new task; each project script you have not trusted yet, the `suggest:` scripts of its inputs included, with its content, or with its diff when a version you trusted changed, and each command of the flow's `requires:` it cannot find on the `PATH` of your login shell, and each secret its script steps name that it cannot find. For a local MCP server, it asks once about its command and the content of each file of the repo its command or args name, such as `./tools/issues.mjs`, and asks again, with the diff, once one of them changes; a file it cannot show, such as a symbolic link or a bundle over 256 KiB, is listed under `not shown:` with its SHA-256, so its changes are asked about too, and one it cannot read refuses the start. A server of your own `~/.verdikt/mcp.yaml` is asked about the same way, since it may run a file of the repo, and its question also shows the code it names outside the repo: by an absolute path or one under `~/`, or by its name in a folder the args give, as in `uv --directory /path/to/folder run server.py`. An environment file (`--env-file`, `.env*`, `*.env`) is named, never shown, and its changes are not asked about. The files those import are not followed, nor is a data file given as `--option=path`: write `--storage=./memory.json`, not `--storage ./memory.json`, for a file the server writes itself, or each step asks about it again. When a step starts, its servers are checked again in the task's worktree: if one runs something you have not approved, the session does not start and offers **Review and start**, which shows it and starts the step once you trust it. A step the run has gone on from opens again without that server. **Trust and start** trusts the listed versions and starts the flow; **Cancel** keeps your prompt and starts nothing. A missing secret is typed in the dialog, masked: **Save and start**, or **Save, trust and start** when there are scripts to trust too, keeps it on this device for every flow and starts the flow. While a command is missing, the dialog offers only Cancel: install the command, then start the flow again. It is the same when Verdikt cannot read the secrets it keeps: the dialog sends you to Settings › Secrets, to set that right before you start the flow again. **Run again** and the test of a step ask the same way, then go on by themselves. A personal script is never asked about, a personal MCP server always is.

The same dialog lists the tools of the project that are new or changed on the branch the flow will run on: those its `tool:` steps run, those of the flows it calls, and those a skill step names in `tools:`. A task started without a flow is asked about every new or changed tool of its branch. Each comes with its code and its helpers, or with the diff since the version you trusted. **Trust and start** trusts these versions on this device. **Start without them** leaves them out of the task: no step can run them there, until a later flow started in the task uses them. It is not offered when a `tool:` step needs one of them. **Cancel** creates no task, no worktree and no branch. The dialog also names the secrets of these tools it cannot find, without holding the start: the step asks for them. A personal tool is not listed: it asks at its first call. For a flow with `task: false`, the dialog lists the tools of your checkout as they are now, committed or not, since those are the files that run; the start stops if a tool of a `tool:` step is no longer there. Who last changed a tool is left out when Git takes long to say.

### A flow that trusts its tools

`trust-tools: true`, at the top level of a flow, lets its new and changed tools run without asking whether you trust them, at the start and during the run:

```yaml
version: 2
trust-tools: true
steps:
  - skill: improve-tools
```

The line counts by itself once it is in the file of the flow on the default branch of the remote, `main` for most, as last fetched. Before that, the start asks once: **Trust and start** keeps your yes for this exact version of the file, and **Ask me for its tools** asks about each tool, as for any flow. It also asks for a personal flow, for the local copy of a flow, in a repository with no remote, and when it cannot read the file on the default branch. When the branch the flow runs on has tools that differ from the default branch, it asks once about those, even if the line counts already. When git cannot read the commit the flow starts from, the line does not count and each tool asks.

The answer is fixed when the run starts: a line added during the run changes nothing for it. It covers the tools seen at the start and those the run writes. Files you bring in yourself during the run, with a `git switch` in the checkout when the flow has `task: false` or a merge by hand before Retry, count as the run's. These still ask:

- `confirm: true` on a step, and the `confirm:` of a tool an agent runs, even if the tool lost it during the run. The `confirm:` of a tool does not make a step ask;
- a tool of the worktree with a version the start did not see, when the branch moved meanwhile, or when Verdikt brings in files this run did not write: running the flow again, restarting a step kept from an earlier run, keeping a variant of an earlier run, or making the worktree again from the base or the remote branch;
- a tool whose header does not read at the start, each time an agent runs it once it is repaired;
- a secret that is missing;
- the `run:` scripts of the flow, `launch.sh` and the MCP servers;
- a personal tool;
- the tools of a flow it calls, which follows its own line.

Outside the flow, these tools are still new. Settings › Scripts lists the flows you said yes to, and revokes them: a run that rests on your yes asks as usual from its next tool on. A run whose line is on the default branch rests on no yes, so stop the run to stop its tools.

## A tool step

A step can run a tool, a script of `.verdikt/tools` whose header says what it takes and what it gives back:

```yaml
version: 2
inputs:
  client: { type: text, required: true }

steps:
  - tool: clients/find # .verdikt/tools/clients/find.py
    id: find # without it, the step is named after the tool: find
    with:
      client: ${{ inputs.client }}
      limit: 10

  - tool: clients/add
    confirm: true # shows the values, and runs only once you say yes
    with: { name: "${{ inputs.client }}" }

  - skill: implement
    args: The client is ${{ steps.find.outputs.id }}
```

A tool of the repo wins over one of yours, in `~/.verdikt/tools`, with the same name. The tools are read where the flow is: at the base commit for a project flow, in your checkout for its local copy, and for a flow with `task: false` when it starts.

`with:` gives each input of the tool its value, by name: text, a number, `true` or `false`, or a list for an input that takes several. For a tool whose header declares no input, `with:` is a list of arguments instead: `with: [--limit, 10]`. References work in the values, never in the name of the tool, so that the start knows every tool the run may use.

Verdikt checks the step when it reads the flow, and keeps the flow listed with its problem when the tool does not exist, `Step 2 runs clients/ad, which is not a tool.`, when a required input has no value, when the tool has no input of that name, or when a value has not the type the input asks for. A number is a plain decimal, such as `10`, `-3` or `0.5`: `1e-7`, `0x10` and `+5` are refused, when the flow is read as when the tool is called. A value that holds a reference has its type checked only once the reference is filled.

The header of the tool says its outputs, its secrets and its time limit, so the step takes no `outputs:`, `secrets:` nor `timeout:`. A later step reads an output of the header as `${{ steps.find.outputs.id }}`; when the header declares no output, Verdikt keeps every output the tool prints and does not check the names: a name it did not print reads as empty, and an output longer than 64 KiB is left out. The other keys are `foreach:`, `max_parallel:`, `next:`, `max:` and `notify:`, as on a `run:` step. Like one, a tool step always goes on by itself. Verdikt never runs a tool a second time by itself after an interruption: only a tool that never began [may start by itself](#when-a-tool-step-asks).

The tool runs in the task's worktree, or in the lane of its item, a personal tool included, and the file that runs is the one there when the step starts. With `task: false` it runs in your checkout. A tool played as a variant gets [`VERDIKT_ARTIFACTS_DIR`](#each-variant-from-the-same-start), as a script does. A flow started from its local copy brings its tools into the worktree with their helpers, except one the task already changed. A helper that is not UTF-8 text cannot be brought.

### When a tool step asks

Before the tool starts, the step may ask you, one question at a time:

- whether you trust the tool, when it is new or changed since you trusted it, even after the start of the flow, or when it is a personal tool you have not trusted yet. A [flow that trusts its tools](#a-flow-that-trusts-its-tools) skips this question for the tools of the project;
- whether to run it, when the step says `confirm: true`. The `confirm:` in the header of the tool is for agents: a step does not follow it;
- for a secret the tool names that is neither in Settings › Secrets nor in the `.env` of the project.

While it asks, the step reads as suspended and the task counts among those that need you. Your answer goes on with the same attempt. A no fails the step, which then offers **Retry** and **Skip**. A `notify:` script is told of the `confirm: true` question only. Wrong values fail the step before any question.

An exit code other than 0 fails the step, and `next:` may route on it as for a `run:` step. An output the header declares that is longer than 64 KiB fails it too. A stop, a task turned off or a budget reached stops every process of the tool. When Verdikt quits while the tool runs or asks, the step reads `was stopped`, and **Retry** reads the tool again and takes the same values. In a run that kept a variant, however long before the quit, a step whose tool never began, because it was still asking for instance, starts by itself the next time Verdikt opens, if its task was on, and asks again.

### Tools for a skill step

`tools:` names tools for a skill step, one by one or by folder:

```yaml
steps:
  - skill: follow-up
    tools: [clients, stats] # every tool of clients/, and the tool stats
```

The agent of the step is told these names. They are advice: it can still use the other tools of the project.

A name that is neither a tool nor a folder of tools keeps the flow listed with its problem, and the question at Start covers the tools named here that are new or changed.

### Tools from an agent or a script

An agent in its session, and a `run:` script, find and run the tools of the worktree with one command:

```bash
"$VERDIKT_COMMAND" tool list                 # the folders, with their tools
"$VERDIKT_COMMAND" tool list clients         # what each tool of a folder does
"$VERDIKT_COMMAND" tool show clients/find    # its inputs, its outputs and an example
"$VERDIKT_COMMAND" tool run clients/find --name nova
"$VERDIKT_COMMAND" tool check clients/find   # whether it is written well; runs nothing
"$VERDIKT_COMMAND" tool guide                # how to write a tool
```

`run` prints the result on stdout, as JSON when the tool gives several outputs, and its log on stderr. In the JSON, a text stays a text even when it reads as a number, and a whole number of more than 15 digits is written as a text, so that none is lost. **Copy the command** on the page of a tool gives this line.

Verdikt asks the user what it asks for any call of an agent: to trust a tool that is new or changed, its `confirm:`, a missing secret. A script follows the same rules. The command cannot answer these questions.

### The task a tool runs for

A tool that runs for a task, called by an agent of its session, by a step of its flow or by you beside the conversation that writes the tool, gets two variables, with nothing to declare in its header:

- `VERDIKT_TASK`, the id of the task;
- `VERDIKT_TASK_LABELS`, the labels the task shows when the tool starts, as a JSON object: `{"client":"t-leclerc","urgent":null}`, where a label with no value is `null`, and `{}` when the task has none.

A tool you run from its page, outside any task, gets neither. Verdikt does nothing else with them: a tool that calls a paid API can send them to its own server, to count what each client costs. A variable of the same name in the `.env` of the project does not replace them.

The exit code of a `tool` command says how it went; the other commands of `"$VERDIKT_COMMAND"` only end with 0, 1 or 2:

| Code | Meaning                                                  |
| ---- | -------------------------------------------------------- |
| 0    | done                                                     |
| 1    | refused, or the tool failed; stderr says why             |
| 2    | the command is written wrong                             |
| 3    | the user has not answered yet                            |
| 4    | Verdikt cannot be reached                                |
| 5    | the tool still runs, or the task is still being prepared |

In an agent's session, the command ends after 90 seconds with 3 or 5 and gives the line to type next, `"$VERDIKT_COMMAND" tool wait <call>`. The tool goes on meanwhile, and a yes given later still runs it.

In a `run:` script, the command waits for the end of the tool, the answer of the user included, until the `timeout:` of the step stops the script: 10 minutes when unset. When the script ends or its step is stopped, its calls end too: a question still open closes, and a tool that still runs is stopped, even one started in the background. A Retry asks and runs again.

In a Codex step, write `verdikt tool`, which works in every permission mode. Without full access, the sandbox of Codex keeps `"$VERDIKT_COMMAND"` from reaching Verdikt: the command fails at once and says so, with code 4 for `tool`. A `notify:` script and the test of a step cannot run tools.

## One step for each item

A skill step, a `run:` step or a `tool:` step with `foreach:` plays once for each item of a list, one item after the other:

```yaml
steps:
  - run: scripts/list-packages.sh # records "$VERDIKT_COMMAND" output packages='["auth","billing"]'
    id: list
    outputs: { packages: { type: text } }

  - skill: upgrade
    foreach: ${{ steps.list.outputs.packages }}
    args: "Upgrade ${{ item }}"
```

The list is read when the step starts, from a reference, from a YAML list written in the file, or from text: a JSON array, or one item per line, blank lines left out. An item may be a JSON object: `${{ item.<field> }}` reads one of its fields, and the task names the item by its `label` field, else by the item itself. In a skill step's `args`, `${{ item }}` is replaced as an output is, by `[item]` with the value in an `<output step="<id>" key="item">` block after the prompt; a script reads it on stdin, in `item`. `${{ item }}` outside a `foreach:` step, or a `foreach:` that reads `${{ item }}` or a later step, keeps the flow listed with its problem. `max_parallel:` may only say `1`: items run side by side only in their own worktrees, with `workspace: own` (see below).

Each item is an item run of its own, under the step in the task's sidebar, labelled with its item, with its own session for a skill step and its own log for a script. Every item of a skill step starts from the session of the step before the `foreach:` step, as its `session:` says. Once the last item ends, the step's outputs are, for each key, a JSON list of what each item recorded, in their order (`null` for an item that recorded nothing), so the steps after it read `${{ steps.upgrade.outputs.<key> }}` as one list; an empty list plays no item and gives `[]`. An item that fails fails the step, and its `next:` answers `failed`, with the outputs of the items before it.

An item object of a skill step may change how its own session starts: its `skill`, `agent`, `model`, `effort`, `args` and `budget` fields replace the step's for that item alone, and a field it leaves out keeps the step's. An item that calls a skill the repository does not have, an agent that is unknown or cannot do what the step asks, or an effort that is none of Verdikt's, fails without a session and fails the step; if it is the step's first item at launch, the run does not start. A `run:` or `tool:` step reads only `budget`.

```yaml
- skill: implement
  id: try
  foreach: |
    [{ "label": "careful", "model": "opus" },
     { "label": "terse", "skill": "implement-terse", "effort": "low" }]
```

### Lanes in their own worktree

`workspace:` says where the items of a `foreach:` step play. `shared`, the default, plays them in the task's worktree, one after the other. `own` plays them all at once, each in a lane worktree of its own: a detached worktree beside the task's, at `<task worktree>.lanes/<run>/<step>-<item>`, made from the commit the step starts on, with the task folder and the step's `state:` paths cloned in. A script step of a lane runs in its lane worktree, on a port range of its own in `VERDIKT_PORT`. When a lane worktree cannot be made, its lane fails with the reason and the others play; **Retry** makes it again from the same commit.

|                 | `workspace: shared` (default)                                | `workspace: own`                                                        |
| --------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Where           | the task's worktree, one lane after the other, reset between | a worktree per lane, from the task's state, uncommitted edits included  |
| Lanes run       | one at a time                                                | at the same time                                                        |
| Nesting         | one level                                                    | two levels of worktrees under the task                                  |
| Cost per lane   | none                                                         | a checkout, a setup script, its own port range                          |
| The lane's code | reset after its turn; a losing lane's code goes              | its worktree, deleted when the lane loses                               |
| Joined by       | a later `choose:` step, if any                               | exactly one later step: `choose:` with `merge: winner`, or `merge: all` |
| Use it for      | a skill or short flow per lane                               | long flows, a dev server, parallel lanes                                |

An A/B keeps one lane: a later `choose:` step picks it, and `merge: winner` merges it into the task's worktree.

```yaml
- run: ./scripts/try.sh
  id: try
  workspace: own
  foreach: |
    careful
    terse
- choose: ${{ steps.try.outputs }}
  ask: Which one goes on?
  merge: winner # the kept lane is merged into the task's worktree
```

Parts keep every lane: each did a different piece of the work, and a later `merge: all` step merges them all into the task's worktree: it joins the nearest `own` step before it that no other step joins.

```yaml
- skill: implement
  id: parts
  workspace: own
  foreach: |
    api
    ui
- merge: all # git merges every part into the task, no agent
- run: pnpm test
```

The merge step checks each lane with `git merge-tree` against the task and the lanes merged before it, then merges them in the order of the file, with no agent: nothing is rewritten and it costs nothing. The task's branch, `HEAD` and index do not move: the merge lands in the task's worktree as uncommitted changes. The documents each lane wrote come back to the task folder in the same order; when two lanes wrote the same document, the first keeps its name and the next one's goes under `variants/<lane>/`. A lane that failed or was skipped is left out.

When a lane changed the same lines as the task or a lane merged before it, git writes that lane with its conflict markers into the task's worktree, and an agent resolves them in a session of its own, titled `Resolve the conflicts of <lane>`, with the agent, model and effort `resolve:` gives: the default agent and `medium` unless the step says otherwise, with `sonnet` for Claude and the default model of another agent. Each time the agent's reply ends, the step checks the files again: once no marker is left, it goes on with the next lane. When markers are left, or the agent's session stops on an error, the step waits for you: **Resolve in a session** opens that session for you to finish the work and press `Next step`, and **Leave <lane> out** puts the task's files back as they were before that lane and goes on without it. `resolve: always` also has an agent review the whole merge, from the commit the lanes started from to now, even when no lane conflicted.

```yaml
- merge: all
  resolve:
    agent: claude # the agent that resolves a conflict; the default agent when not set
    model: opus # when not set, sonnet for claude, or the default model of another agent
    effort: high # medium when not set
    always: true # review every merge, clean or not
```

`agent:` takes the same names as [on a skill step](#the-agent-of-a-step). Its command is asked for before the flow starts, like that of any step.

Git writes no marker for some conflicts: one lane deletes a file another changes, both change an image, or both rename the same file. No agent decides those, you do. The step waits and says what each side did, such as `docs deleted logo.svg, design changed it`, and you click the version to keep, or **Delete the file**. When the lane also conflicts in a text, the agent resolves the text first; when it does not, no session opens. Once each file has its version, the merge goes on by itself, and the merge step says what was kept. If you change such a file yourself while the step waits, your first click replaces nothing: the step says the file changed and offers to keep it as it is. When git has no two versions to offer, you keep the files as they are, after you put them right by hand if needed, or leave the lane out.

`resolve: always` alone is short for `always: true` with the default model and effort.

An `own` step must be joined by exactly one later `choose:` or `merge: all` step, cannot say `max_parallel:` nor a `session:` of `reuse` or `fork`, and a flow keeps at most 6 lane worktrees at once, nested forks counted together; a flow that breaks one of these rules stays listed with its problem. Once the winner is kept, the parts are merged, or the run is over, the lane worktrees are removed; archiving the task removes them too.

## How a step ends

- `then: waits`, the default: the session stops after the step's reply, and the next step starts when you click **Next step**.
- `then: goes-on`: the agent is told to end its last reply of the step with a line holding exactly `<verdikt-step-done/>`, once the skill is done and nothing is left to ask you. The next step starts as soon as a reply ends with that line. If the agent asks you a question instead, the flow waits for your answer, and goes on after the reply that ends the step.

Each next skill step starts a new session of the task, with its own model and effort, and a fresh conversation unless its [`session:`](#the-conversation-of-a-step) says otherwise: what a step must know of the earlier ones then comes from the task's documents and the [step outputs](#step-outputs). The page opens the new session, and the session of an ended step links to it. Settings are frozen when the flow starts, so editing the file never changes a run under way.

## When a step fails

A step that fails stops the flow: the step shows in red with its log and, in the task view, the reason it could not go on, and the task shows `Step 2 failed` with **Retry** and **Skip**. A variant is the exception: one that fails [leaves the choice](#each-variant-from-the-same-start), and the others go on. Nothing goes on by itself: no step is retried, and there is no way to carry on past a failure without saying so. A notification says a step failed, and another that a run finished or failed: **Flow failed or finished**, in the notification settings, turns both off. The one of a failed step leaves the system once the run goes on, with **Retry** or **Skip**, or ends; if the step fails again, a new one shows. **Stop** clears what the steps of the run told, and leaves the notifications of its sessions that are still open. Turning the task off, or archiving it, clears those of its steps and of its sessions, and a task that is off tells nothing.

- **Retry** plays the step again, as the same step run and round. A script gets the same `VERDIKT_STEP_RUN_ID`, so it can tell it already ran and avoid acting twice. The earlier attempts stay on the step, each with its log or its conversation, its exit code and its dates: the arrow beside the step's name and the step's panel in the graph list them as runs. Retry, like an answer, an approval or a variant kept, turns on a task that is off.
- **Skip** ends the step as skipped, with no outputs, and goes on where its `next:` leads. When that depends on the step's answer, Verdikt asks: `Skip step 3. Where does the flow go next?`, with a button for each step `next:` names. A step with no `next:` goes on to the step below it in the file, and skipping the last step ends the run. On a paused run, Skip passes the step and the run stays paused until **Resume**. A later step that reads an output of a skipped step does not start: the task shows `Step 4 needs the outputs of open-pr, which did not run`, with **Skip**.

A step cut by **Turn off**, or found running when Verdikt starts with no process left behind it, did not fail: it reads `Step 2 was stopped`, with **Retry** and **Skip**. A step an agent plays offers **Continue** first: the same conversation goes on where it was cut, while **Retry** starts from scratch in a new one. Verdikt starts no script again by itself, except [right after a Keep](#each-variant-from-the-same-start); for a script step the banner adds `This step may already have acted.`, and the step's page keeps the log the script had written.

Quitting Verdikt, or closing its window, while an agent works or a script runs, a step's or `launch.sh`, asks first and lists them.

## Taking a run in hand

The **…** menu of the flow strip, and of the run in the task view, holds what the run allows:

- **Pause flow**: the step under way ends as it would, and the flow holds before the next one, until **Resume** (on the banner, on the run in the task view, or **Resume flow** in the menu of the flow, or of its row in the sidebar). The flow says `Pausing` as long as a step, or a part beside it, still works, then `Paused`; a step that failed, was stopped, asks a question or needs the outputs of a skipped step is shown first. Pausing from a sub-step pauses its sub-flow alone: the run says so in the task view, and so does a banner on the steps of the run, both with **Resume** for the sub-flow.
- **Restart from step…**: picks a step the run played, and opens the same dialog as **Restart the run from here…** on a node of the graph. That step and every step after it play again, with the flow as it was when the run started, and the steps before it keep their results. The dialog lists what replays and lets you change the input of a skill step. The steps played before stay in their old round. Scripts get a new `VERDIKT_STEP_RUN_ID` and may act again. A restart is not offered while a step runs.
- **Run again with the modified flow…**, once the run is over: a new run, in the same task, of the flow as the task's worktree holds it now, committed or not. It is greyed, with the reason under it, until this task changes the flow, or a skill, a script or an MCP server it uses, or has another value for [a label the flow sets](#the-labels-of-the-task): a change on the main branch or in your local folder does not count until it is in the task's branch. Two things are read elsewhere: a personal flow in your home, and a flow launched from your local copy in that copy, for what the task did not change. The dialog lists each step: the leading steps that succeeded and did not change are **kept**, with their results, and the rest **runs again** from the first changed step. When an input takes another value from a label of the task, the steps that read it count as changed, every script step among them; when no step says it reads it, all of them run again. Kept steps do not run, notify or call their scripts again. When a step that already ran runs again, the run starts on a branch of its own, `<branch>-run-2`, from the files as they were just before that step, uncommitted ones included, and with the modified flow, its scripts and its skills. The first branch does not move: its commits stay there, and Verdikt keeps the files that were not committed. The documents of the first run are listed as versions of `Run 1`. When steps are only added at the end, the run goes on in the same branch with the current files. `launch.sh` does not run again. It is refused, with the reason, while an agent works in the task or while a merge or a rebase is under way. The dialog names the branch and the files it starts from, and says where the new version is read. A script the flow now runs is put into the worktree when the task lacks it or did not change it; a script you changed in this task keeps your change. One that changed since you trusted it is asked about with its diff before the run starts. The earlier run stays as it was; the sidebar numbers the runs (`run 2`) and folds the kept steps into one line (`3 steps from run 1 · kept`).
- **Run another A/B…**, once the run is over, for a flow whose foreach step goes over a flow input: a new run on the same goal that starts from a step you pick, up to the foreach step, keeping the results of the steps before it. Check the variants to run; an unchecked variant that already ran keeps its result, one that never ran does not run, and **Add a variant** adds one. The dialog warns when the commit or the goal differ from the earlier run.
- **Stop flow…**: after you confirm, ends the run as canceled: no later step starts and a running script is stopped. A step's session stays open.

**Run this step again**, in the right-click menu of a step's session, plays only that step again, with the same input, once the run waits on it; nothing else moves.

## Where a step goes

By default a step leads to the step below it, and the last step ends the run. A flow that starts with `version: 2` lets a step say where it goes instead; under `version: 1`, the default, a step with `next:` keeps the flow listed with its problem. `next:` names one step id, or `end` to end the run there, or a table that sends each answer of the step to a step:

```yaml
version: 2
steps:
  - skill: implement
    id: build

  - run: scripts/test.sh
    id: test
    next:
      ok: review # exit code 0 answers "ok"
      failed: build # any other exit code answers "failed"
    max: 3 # goes back to build 3 times at most

  - run: scripts/triage.sh # records "$VERDIKT_COMMAND" output outcome=minor
    id: triage
    next:
      minor: end
      major: review

  - skill: code-review
    id: review
```

A step's answer is, in this order: the output named by `answer: ${{ steps.<id>.outputs.<key> }}` (this step's or an earlier one's), the step's own `outcome` output, then `ok` when it succeeded and `failed` when it failed. A script whose step has a `next:` table answers `failed` for a non-zero exit code instead of failing the run; a script that crashed, ran out of time or was stopped still fails it. A step whose answer the table does not list stops the run: the task shows `Step 2 answered "flaky", which its next: does not list` (or `Step 2 gave no answer`) with **Rerun the step**.

A step whose `next:` goes back to an earlier step must say with `max:` how many times in a row it may: from 1 to 99. The count starts again when the run comes into the loop from outside it. Once the limit is reached the run stops, the task shows `Went back to build 3 times, the most this flow allows`, and **One more round** goes back once more. In a step's `args`, `${{ loop.round }}` stands for how many times the run played that step before (0 the first time); the flow strip shows `round 2` and on, and a step played again replaces the outputs of its earlier round.

`on_fail: { goto: build, max: 3 }` is short for `next: { ok: <the step below>, failed: build }` with `max: 3`. A step has `next:` or `on_fail:`, not both. A step the run did not take shows `skipped` in the flow strip. A `next:` to a step the flow does not have, a way back with no `max:`, a step no other step leads to, or an `answer:` that reads a later step or an output the step does not declare keeps the flow listed with its problem, at its line in the file.

## Ask, or wait for your approval

A step can stop the run until you answer it. An `ask:` step asks a question and runs nothing:

```yaml
version: 2
steps:
  - skill: implement
    id: build
    outputs: { pr_url: { type: url } }

  - ask: Open ${{ steps.build.outputs.pr_url }} for review now?
    id: review
    fields: # optional values asked with the answer
      reviewer: { label: Reviewer, required: true }
      scope: { type: choice, options: [api, web] }
      note: {} # free text, optional
    next: # its keys are the buttons
      open: open-pr
      later: end

  - run: ./scripts/open-pr.sh
    id: open-pr
    confirm: true # shows what it will run, and runs only once approved
```

When the run reaches the step, it is suspended: the task shows the question and its fields in a card over the graph of the run, with the step it waits on and its buttons always in view, the sidebar counts the step among those that need you, and a notification says `Has a question` (behind **Needs you** in the notification settings). The notification leaves the system once the question is answered, from the app or by a script, once the flow is stopped, and once the task is turned off or archived. When the session of a variant asks, its notification names the variant, `Has a question · careful`. A field is text unless it says `type: choice` with its `options:`; `required: true` marks the field with `*` and keeps the buttons off until it is filled; a button that is off says which fields to fill first. The keys of `next:` are the buttons, and the one you pick is the step's answer, which chooses where the run goes; without `next:`, the step has one button, **Continue**, and the run goes on below. An `ask:` step takes only `id:`, `fields:`, `notify:`, `next:` and `max:`, and no field is named `outcome`.

The answer is recorded with the step run: a later step reads a field as `${{ steps.review.answer.reviewer }}` and the button picked as `${{ steps.review.answer.outcome }}`; a field left empty is not recorded. A step right after an `ask:` step has no conversation to go on from, so it cannot say `session: reuse` or `fork`.

`confirm: true` on a skill or `run:` step suspends the run before the step starts: a card, `Run this step?`, shows the command the session will get or the script it will run, with the values it reads: the flow's inputs, for a script, and the outputs of the earlier steps, and **Approve** starts it while **Reject** ends the run. A step with `confirm: true` has no `foreach:`.

A suspended run stays suspended when you quit Verdikt and open it again, with no time limit; you answer from the task on this device. On a `tool:` step, the question comes [with the others its tool may ask](#when-a-tool-step-asks), and closes when you quit Verdikt: the step then waits for **Retry**, or [asks again by itself](#when-a-tool-step-asks) in a run that kept a variant.

## Choose a variant

A `choose:` step keeps one of the variants a `foreach:` step played, and the run goes on with it:

```yaml
version: 2
steps:
  - skill: implement
    id: build
    foreach: |
      claude
      codex

  - skill: compare
    id: judge
    outputs: { choice: { type: text }, reasons: { type: text } }

  - choose: ${{ steps.build.outputs }}
    id: pick
    ask: Which one goes on? # a person picks…
    suggest: ${{ steps.judge.outputs }} # …the judge's pick preselected
    notify: ./scripts/ask-slack.sh # also asked through a script, see below
    next:
      claude: review
      codex: review
```

Who answers depends on the keys:

- `ask:` alone: you pick, from a card that lists the variants, each with its agent and the time its last start took. Buttons open what a variant changed and each document it wrote, without picking it; `Changed nothing` says it did neither. The documents written since the variants ended, such as the report of a judge, have their buttons under the list. A variant that failed or was skipped is on the card too, `failed, set aside` or `skipped, set aside`, and cannot be picked.
- `ask:` and `suggest:`: the judge's ranking orders the card, its first variant is preselected, and you confirm or pick another.
- `answer:` alone: the judge picks and the run goes on without asking anyone. `answer:` takes no `ask:`, `suggest:` or `notify:`.

A judge is any earlier skill or `run:` step that declares, in its `outputs:`, the output it is read from. `${{ steps.judge.outputs }}` reads its `choice` output, and its `reasons` output as the lines under **Why**; `${{ steps.judge.outputs.winner }}` reads the `winner` output as the choice instead. The choice is either one label, or a JSON list in rank order whose entries are `{ "label": "codex", "score": 0.82, "why": "smaller diff" }`; the card shows the rank, the score as a bar and each reason. A judge that alone picks a label no variant has fails the step.

The variant kept gives its outputs to the step run, with its label as `outcome`: a later step reads `${{ steps.pick.outputs.pr_url }}` from the variant kept, and `next:` routes on the label. **End the run** on the card stops the run, as the flow strip's stop does.

### Each variant from the same start

A `foreach:` step that a `choose:` step reads plays every variant from the same start, and only the kept one reaches the steps after the choice:

- Before the first variant, Verdikt snapshots the worktree, tracked files and new ones alike, minus what git ignores, into a ref of its own, `refs/verdikt/runs/<task>/<run>/<step>/start`. Your branch, `HEAD` and the index do not move.
- After each variant, however it ended, its changes are set aside on a ref beside the start, and the worktree, the task folder and the `state:` paths go back to the start, so the next variant sees none of them. The task's own documents, such as `task.md`, are not counted in a variant's changed files.
- A variant that fails leaves the choice and the others go on; the step fails only when no variant succeeded. A sub-flow played as a variant fails as soon as one of its steps does. **Skip** on a variant passes that variant alone.
- **Keep** merges the kept variant into the worktree as it is, against the start, and brings back its task documents and `state:` paths. A document written in the task folder after the variants ended, such as the report of a judge, stays; when it and the kept variant changed the same document, the variant's takes the name and the other is kept beside it, as `plan-2.md`. If the merge conflicts, the choose step fails and nothing is written; **Retry** tries the Keep again. You can quit right after: the next time Verdikt opens, it finishes the Keep, leaves the task on and starts the next step, again if you quit less than 5 seconds after the variant was kept and cut it. A `tool:` step starts there only if its tool had not: one that may have run waits for **Retry**. A paused run stays paused.

Each step a flow plays gets `VERDIKT_RUN` (the run, `r1` for the task's first flow run, `r2` for the next, whatever the flow), `VERDIKT_STEP` (the step id) and `VERDIKT_VARIANT` (the variant's label, empty outside a variant). A variant also gets `VERDIKT_ARTIFACTS_DIR`, the absolute path of its own folder, `.verdikt/runs/<run>/<step>/<slug>` in the worktree, where it writes what a judge should read: a summary, a benchmark, a screenshot. Git ignores `.verdikt/runs/`. The `<slug>` is the label folded to lowercase letters, digits, `.`, `_` and `-`, so `Très rapide` writes to `tres-rapide`, and a slug over 64 characters is cut short and ends with a fingerprint of the whole; two labels with the same slug, or a label with no letter or digit, fail the step before its first variant. A skill session keeps these values for every later launch, a resume included.

```yaml
steps:
  - run: ./scripts/try.sh # writes $VERDIKT_ARTIFACTS_DIR/summary.md
    id: try
    foreach: |
      careful
      terse
    keep: artifacts # the default; `none` adds nothing of the others to the task
    state:
      - .cache/bench # goes back to the start after each variant

  - skill: compare
    id: judge
    args: "Compare the variants in ${{ steps.try.dir }}: ${{ steps.try.variants }}"

  - choose: ${{ steps.try.outputs }}
    id: pick
    ask: Which one goes on?
    suggest: ${{ steps.judge.outputs }}
```

- `${{ steps.<id>.dir }}` is the folder of the step's variants, relative to the worktree, `.verdikt/runs/r1/try`.
- `${{ steps.<id>.variants }}` is a JSON list of the variants, each with its `label`, `status`, `dir` and `outputs`, handed to a skill step as a data block after the prompt. Both refuse a step that is not a variant step.
- `keep:` on the flow or on the step says what stays of the variants not kept: with `artifacts`, the files of each one's folder become task documents under `variants/<slug>/` of the task folder, or `variants/<slug>@r2/` from the second run of the task on; with `none`, they are not added to the task. The files of the kept variant's folder become task documents under their own name either way, and a document of that name an earlier choice left there moves under the folder of the variant it came from; any other gets a number. Verdikt shows one row per document name, whose menu goes from one version to the other. A file in a folder of its own, such as `charts/a.html`, is kept too, but the task lists only the files right in the task folder or under `variants/<slug>/`. What each variant changed is kept, kept variant or not, as long as the task, under `refs/verdikt/runs/<task>/`: archiving the task does not drop it.
- `state:` lists paths of the worktree, relative and inside it, that go back to the start with the rest though git ignores them, such as a cache or a local database.

### A budget for each variant

`budget:` on a variant step gives each variant a limit, in `minutes` from its start, in `tokens` its session spends (input and output, read from its transcript), or both; an item's own `budget` replaces the step's. A `run:` step reads only `minutes`, and so does a variant that runs with Grok, which tells its tokens only once it ended. What a conversation spent before the step went on from it does not count. A `tool:` step takes no `budget:` of its own, only the `minutes` of an item's, and the time its question waits for your answer does not count, nor does the time the question of a tool waits in a sub-flow the variant plays. A variant still running when Verdikt opens again gets all its minutes again, since Verdikt does not know how long it waited or was closed.

```yaml
- id: try
  foreach: ${{ inputs.variants }}
  skill: implement
  budget:
    minutes: 30
    tokens: 400000
```

When a variant reaches its budget, it is stopped: its session is turned off, or its script ended. It ends without its required outputs, is set aside like the others, and the run goes on with the next variant. A notification, **Budget reached · careful**, opens the variant (behind **Needs you** too). The budget is a limit, never a measure: Verdikt shows what you set, `30 min, 400k tokens`, and never what a variant spent.

### Launch and follow the variants

When a flow's `foreach:` list reads one of its inputs, the New task form shows that input as a table of variants, all checked, with **Add a variant**; only the checked ones are played, sent as a JSON list, and with every one unchecked the form says `Check at least one variant.` and **Launch** stays disabled. A variant typed in the new row counts as checked, with or without **Add**. The budget each variant gets shows once in the header, `each: 30 min, 400k tokens`, or in a `budget` column when they differ. A **Steps** card, from the file, says which step plays the variants below one after another, each from the same start.

In the run's step list, a click on a step opens its last round: the variant kept, the run that failed when the step failed, or else its last run. A `merge: all` step opens on the merge itself, not on the session that resolves its conflicts. While the step runs, the list shows `try · 3 variants` and `variant 2 of 3`, then one line for each variant with its skill, its model, its state and its time; a variant that ran opens its session. In the sidebar the step is one line, `try · 3 variants`, with each variant under it marked `done`, `working`, `queued`, `failed` or `budget reached`, then `kept` or `not kept` once the choice is made, when each gets the colour of its rank. That line opens and closes, and leads to no page: it is open while nothing is chosen, folded once a variant is kept, `careful kept` beside it, and stays open while one of its conversations is on screen. A variant that failed or reached its budget carries the failed mark, and so does the line of its step; the variants beside it do not.

Once the choice is made, by you, by a judge or by a script, the tabs the variants opened close and the conversations of those not kept turn off. The page of the choose step says which variant was kept, who chose and when, and lists the variants, each one step from its conversation. Nothing of a variant that was not kept is deleted: its conversation opens like any other and can be resumed, unless the variant ran in a worktree of its own, which is removed at the choice, under a line that says which version the worktree holds, with buttons to its changes and its documents. From its **Changes**, you still go from one variant to the other. A variant without a conversation, such as a script, opens a page that says the same.

## Run another flow: `flow:`

A `flow:` step runs another flow, the sub-flow, as one step of this one:

```yaml
# .verdikt/flows/ship.yaml
steps:
  - skill: implement
    id: build

  - flow: /final ${{ steps.build.outputs.summary }}
    id: final

  - skill: tell
```

The name resolves as the token `/<name>` does in the New task bar: a personal flow wins over a project flow of the same name, and when **Run from** is on the branch of your checkout, or the flow is **New**, the copy there is the one that runs. The text after the name is the sub-flow's text, as if you had typed `/final <text>`, with its references replaced; without text, the sub-flow receives the text of this flow. That text fills the sub-flow's inputs the way it fills them at launch, and a required input it leaves empty fails the step.

The steps of the sub-flow run in its file's order, each with its own agent and session, as they would in a run of their own: the first starts a new session, so the step after a `flow:` step cannot take `session: reuse`. The `flow:` step ends when the sub-flow's last step ends, and its outputs are that last step's: a later step reads `${{ steps.final.outputs.<key> }}`. A sub-flow step that fails fails the `flow:` step, and stopping the run stops its sub-flow too. A secret stays secret: text after the name that reads a secret input or output reaches the sub-flow's first input as a secret one, and an output a sub-flow step declares `secret: true` is secret as an output of the `flow:` step too.

A sub-flow cannot ask for a [skill picked at launch](#a-skill-picked-at-launch).

A `flow:` step takes only `id:`, `foreach:`, `max_parallel:`, `next:`, `max:`, `on_fail:` and `answer:`; the agent, model, session and arguments of each step are the sub-flow's own. With `foreach:`, the sub-flow plays once for each item, one after the other, and `${{ item }}` in the text after the name gives each play its item: each play is a variant a `choose:` step ranks like a skill variant, shown as `flow /<name> · <n> steps` on the card. Like any variant, each play starts from the same start and is set aside once it ends, and what stays of the plays not kept follows the flow's `keep:`; a `flow:` step takes no `budget:`, `state:` or `workspace:` of its own.

The sub-flow is frozen with the run, like the flow itself: its file, the bytes of its scripts and its inputs, so editing it during the run changes nothing. A run started again with a changed flow keeps a `flow:` step only when the called file is unchanged too.

A sub-flow runs one level deep. The flow is listed with its problem, and cannot start, when a `flow:` step names a flow that does not exist, names the flow it is in, or names a flow that has a problem of its own or holds a `flow:` step.

The task shows the sub-flow under its step: in the sidebar, the step unfolds into its sub-steps, open while the sub-flow runs; in the task view, the sub-steps sit under the step, each opening its session or its log; in the graph, the sub-flow's steps are drawn in a frame named `final · /final`, while a `flow:` step with `foreach:` stays one node. When the sub-flow waits on a sub-step that failed, was stopped, asks a question or reached its limit, the step above it says `Sub-flow waits for a decision`; **Open sub-step** on the banner of the steps of the run opens that sub-step, and so does **Answer** on the run in the task view when the sub-step waits for an answer.

## Run a Claude Code workflow: `workflow:`

A `workflow:` step runs one of Claude Code's workflows, an orchestration script of its own agents, as one step of the flow:

```yaml
# .verdikt/flows/ship-deep.yaml
steps:
  - workflow: ship-deep
    id: deep
    args: ${{ inputs.goal }}

  - skill: review
    args: ${{ steps.deep.outputs.result }}
```

The workflow is the file `<name>.js` beside the flow's file: `.verdikt/flows/ship-deep.js`, in the repo for a project flow and in your home for a personal one. The name is a file name, with no space and no `/`, and it does not start with `.` or `__`.

The step opens a new Claude session, which runs the workflow with the Workflow tool, and that workflow alone, without asking for the permission, with the step's `args` as the workflow's arguments. The run stays running while the workflow runs in the background. When the workflow has ended, its result becomes the step's `result` output, as it is when it is text and as JSON otherwise, and the run goes on. A workflow that ended otherwise than completed, or returned nothing, fails the step.

A `workflow:` step takes `id:`, `args:`, `agent:`, `model:`, `effort:`, `foreach:`, `max_parallel:`, `next:`, `max:`, `on_fail:` and `answer:`. It takes no `workspace:` (its items play one after the other in the task's worktree), no `session:` (it starts a new conversation), no `mcp:`, no `outputs:` (its output is `result`), no `secrets:` and no `then:` (it goes on by itself).

The `.js` is frozen with the run, like the script of a `run:` step, and asked about in the start question like one: a project workflow runs only once you approved that version. A workflow whose frozen version is no longer approved when its step opens fails the step before any session opens.

Retry and Restart of a `workflow:` step resume its workflow instead of running it from the start: the new session goes on in the conversation of the step's earlier session, and Claude resumes the workflow run that conversation started, so the agents that already finished keep their results. When that conversation is gone, or the workflow has nothing to resume, the workflow starts afresh. A run again starts it afresh too.

Only Claude runs a workflow. Write `agent: claude` on the step when your default agent may be another one: without it, the start is refused where the default agent runs no workflow. A `workflow:` step whose `agent:` is another one, such as Codex, keeps the flow listed with its problem: `Step 2 runs the workflow ship-deep, but Codex can't run a workflow; only Claude does. Use a sub-flow (flow:), whose steps each pick their agent.` A missing `.js` does too.

## Answer from elsewhere: `notify:`

An `ask:` step, a `choose:` step that asks, or a step with `confirm: true` can also send its question through a script of the repo, which answers for you: the first answer, from the app or the script, wins. A notify reaches the person a step asks; it is not another way to answer, so a `choose:` step takes it with `ask:` or `suggest:`, and an `ask:` step with a `required: true` field takes none, since a relayed answer carries no fields.

```yaml
notify: ./scripts/ask-slack.sh
# or
notify:
  run: ./scripts/ask-slack.sh
  with: { channel: "#ship" } # handed to the script on stdin
  secrets: [SLACK_BOT_TOKEN]
```

The script is frozen at launch and trusted like a `run:` script. When the run is suspended on the step, Verdikt starts it in the task's worktree, with the secrets it names and these variables:

- `VERDIKT_ASK_ID`: the ask the answer is for.
- `VERDIKT_COMMAND`: the `verdikt` command, which only works in a script or session Verdikt started.

It reads the question on stdin, as JSON:

```json
{
  "ask": "choose",
  "question": "Which one goes on?",
  "flow": "ship-compare",
  "run": "0190…",
  "step": "pick",
  "with": { "channel": "#ship" },
  "variants": [
    {
      "label": "codex",
      "rank": 1,
      "score": 0.82,
      "why": ["smaller diff"],
      "kind": "skill",
      "minutes": 12,
      "artifacts": []
    }
  ]
}
```

`ask` is `ask`, `choose` or `confirm`. A variant of a `choose:` step says whether it ran a `skill`, a `script` or a `flow`, and its `minutes` once it ended, rounded up; its `artifacts` stay empty for now. For an `ask:` step the variants are its buttons; for `confirm: true` they are `approve` and `reject`, and `question` is what the step will run, secrets masked. The script answers once it knows:

```sh
"$VERDIKT_COMMAND" flow answer --ask "$VERDIKT_ASK_ID" --choice codex --by "@ana" --via "Slack #ship" --note "smaller diff"
```

`--by`, `--via` and `--note` are optional; the task then reads `Kept codex, by @ana, through Slack #ship`. An answer to an ask already answered is refused, and so is a choice the step does not offer; an `--ask` that names no question open in the task gets `This question does not exist.`, with the id and the first line of every question open in the task. A script only answers the question it was started for: naming another open one is refused too. Once the ask is answered, from the app or by the script, Verdikt stops the scripts still waiting (SIGTERM, then SIGKILL after 10 seconds); the script that answered has 10 seconds to exit before it is stopped the same way. Turning the task off stops them all. A script that exits with a non-zero code shows **Notify failed** on the card, and the question stays open in the app.

## Run a flow on a schedule: Automations

An **automation** starts a flow by itself, with inputs you give once. Create one from the **Automations** page: pick the flow and its repository, fill the inputs or the launch text it takes, then say what starts it: a schedule, from a list or as a five-field cron expression such as `0 8 * * 1-5`, or a tool whose header says `trigger: true`, yours or one of that repository.

- Verdikt must be open for a schedule to start anything. After a sleep, or a time when the app was closed, it starts the latest run it missed, once, and the history says how many others it missed.
- The hours are those of the time zone your computer is in.
- An automation reads its flow again at each start. A flow, an input or a repository that is missing or no longer fits pauses it, and its page says what to fix.
- **Runs with**, shown when this computer has several agents, picks the agent, the model, the effort and the permission mode of the steps that name no `agent:`, and of a `merge:` step that names none. Until you pick one, these steps run with the default agent. A `model:` those steps give is kept when it is one of the agent picked, or else gives way to the model picked here. A step the agent cannot play pauses the automation; an agent this computer lacks holds the run, which names it, and no other agent starts in its place.
- When a script of the flow changed since you approved it, the run is held until you read the script and approve it.
- When the previous run is still working, the new one is skipped. A run that waits for you does not hold back the next one.
- **Run now** starts it at any time, even turned off. An automation a tool starts has no **Run now** when its flow needs something an event brings.
- **From a tool** asks for what the tool looks for, whose changes count and how often it looks. You read its script and trust it before the automation is saved, and again each time the script changes. A tool of the repository, in its `.verdikt/tools`, runs in your checkout, never in a worktree, and is trusted on each computer. When someone changes it and you pull, the automation stops until you read the change. Your own tool of the same name never runs in its place. Two people who each have the automation and count everyone's changes each get a run. What you type for the tool is no place for a key: it goes to your organization's server as typed. An input of the flow whose name is that of a field of the event is filled with it, and the title fills the launch text or else the first text input. You can choose another field, or a value that stays the same.
- When a tool starts it, each new event it finds starts one run, the oldest first and one at a time. An event waits while a run works or is held. A run that waits for your answer lets the next one start. Some events start nothing by themselves:
  - Those the first look finds are only noted. There is a first look when you create the automation, turn it on, change its tool or what you typed for it, or move it to another repository whose own tool starts it.
  - Those more than 24 hours old.
  - More than 20 found at once: Verdikt starts none and asks you which ones to start.
  - Past the 20 newest, when the computer slept or Verdikt was closed: those 20 start without asking, the others never do.
  - After 20 runs in an hour, Verdikt stops looking until you resume the automation, and the events already found wait.
- **What an event says comes from outside: anyone who can write to that service writes it.** An agent gets it apart, as data to read, and the flow never has wider permissions than the ones chosen in the automation, or asks first when none was. A `run:` or a `tool:` step gets the same text raw. Its script must quote it, as in `"$TITLE"`, and never pass it to `eval` or `sh -c`. An event can fill neither a secret input nor one of `type: skill`.

Each run is a task, named after the automation and the time it started, or after its event. In an organization, its members see that name as they see the name of any task, so they read the title of the event. The page of the automation keeps the history of all of them.

In an organization, its server keeps a private copy of your automations, without the values of their secret inputs. On another computer they come back turned off: turning one on there moves it to that computer, and the former one stops running it once it connects.

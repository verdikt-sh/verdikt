# Flows

A flow runs Claude Code skills one after another, one per step, each in a new session of the same task. You start it by typing its token, `/<name>`, in the New task bar, followed by the text of the flow: each step receives it, unless the step names its own text with `args`.

## Where a flow lives

A flow is one YAML file, ending in `.yaml` or `.yml`; its file name is its name, and cannot hold a space.

| Flow         | File                                   | Shared with                            |
| ------------ | -------------------------------------- | -------------------------------------- |
| Project      | `<repo>/.verdikt/flows/<name>.yaml`    | everyone who clones the repo           |
| Personal     | `~/.verdikt/flows/<name>.yaml`         | only you, in every repo                |
| Organisation | `flows/<name>.yaml` of the plugin repo | every member, as `/<namespace>:<name>` |

Keep one file per name: when both `<name>.yaml` and `<name>.yml` exist, the flow cannot start until you remove one. A personal flow wins over a project flow of the same name. Verdikt only reads flows: change one in its file, through a pull request for a shared one. The organisation's plugin repository is set by `VERDIKT_ORGANIZATION_PLUGIN_REPOSITORY` (see [self-hosting](self-hosting.md)).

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
    effort: high # low, medium, high, xhigh or max

  - skill: code-review
    args: focus on $ARGUMENTS # the step's own text; $ARGUMENTS stands for the flow's text
```

Every step names a skill the repo offers: a project skill, one of yours, or an organisation skill as `<namespace>:<skill>`. A flow whose step names a missing skill stays listed in the Flows tab with its problem, and cannot start.

## What a step receives

A step starts with `/<skill>` followed by its text:

- without `args`, the text of the flow, as typed after `/<name>`;
- with `args`, that text instead. Each `$ARGUMENTS` in it is replaced by the text of the flow, so `args: focus on $ARGUMENTS` started with `/ship add rate limiting` gives `/code-review focus on add rate limiting`. When the flow was started with no text, each `$ARGUMENTS` is dropped with the spaces around it.

`args` holds at least one character besides spaces; a flow whose `args` is empty or not text stays listed with its problem. The flow strip shows the next step's skill and the start of its `args`, and the whole prompt on hover; the flow's page in the Flows tab shows each step's `args` under its skill.

## Step ids

Each step has an id, which names it within its flow and in the record of each run. Write it with `id:`, for instance `id: build`; an id holds at least one character, no space, and does not start with `__`. A step without `id:` takes its skill as its id, or, when another step already has that id, the skill followed by `-2`, `-3` and on until the id is free, the ids written in the file being taken first: two `implement` steps without `id:` are `implement` and `implement-2`. Two steps with the same `id:` keep the flow listed with the problem `Step 3 has the id "build" of step 1.`, and it cannot start. The ids are fixed when the flow starts, with the rest of its settings.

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

The path starts with `./`, is relative and holds no `..`: it is read from the repo's root for a project flow, from the plugin repo for an organisation flow, and from `~/.verdikt` for a personal one. It names a regular file that exists; a missing file, a symbolic link or a folder keeps the flow listed with its problem, such as `Step 2 runs ./scripts/check.sh, which does not exist.` A script step has no `then:`: it always goes on by itself. A flow may start with a script step: the task and its worktree are created with no session, the step waits for the worktree's `launch` to end, and the page opens the step's log.

The script is frozen when the flow starts: Verdikt keeps its bytes, read at the base commit for a project flow. When the run reaches the step, it reads the file again in the task's worktree; if it changed or is gone, the step does not run and shows the diff. A project or organisation script runs only once you trusted that version, as `launch` does: the question at Start asks for it, and a version still untrusted when the step comes fails the step without asking. A personal script is yours and runs at once. The script runs as you, with the network, in the task's worktree, through the interpreter its shebang names. It receives:

- on stdin, one JSON object: `{"inputs": {"arguments": "<text of the flow>"}, "steps": {"<step id>": {"outputs": {…}}}, "task": {"id", "branch", "worktree", "repo"}}`, where `steps` holds every step of the run before it;
- in its environment, `VERDIKT_INPUT_ARGUMENTS` (the text of the flow), `VERDIKT_FLOW_DIR` (the folder its path is read from), `VERDIKT_PORT` (the base port of the task) and `VERDIKT_STEP_RUN_ID`.

A script step can hand values to the script steps after it. It records each one with `"$VERDIKT_COMMAND" output key=value`, and the later scripts read it on stdin in `steps.<id>.outputs`:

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

A key is made of letters, digits and `_`, does not start with a digit and holds 64 characters at most; a value holds 16 KiB at most; a step records 100 keys at most, and writing a key again keeps its last value. The command prints why it refused a value and exits 1. Only a script step can record outputs yet: from a session, the command answers `Only a script step can record outputs yet.`

Exit code 0 starts the next step. Any other ending fails the step and the flow: an exit code, a signal, its time limit, a script changed or not trusted, a task whose worktree could not be created, Verdikt quitting while it ran, or the task turning off. The flow strip opens the step's page while it runs: a read-only log, streamed line by line, and how the step ended; a script that exits 127 also shows the command it could not find, when its shell named it, and the `PATH` it ran with.

### The question at Start

Before a flow starts, Verdikt asks once, in one dialog, about everything it would refuse later: each project or organisation script you have not trusted yet, with its content, or with its diff when a version you trusted changed, and each command of the flow's `requires:` it cannot find on the `PATH` of your login shell. **Trust and start** trusts the listed versions and starts the flow; **Cancel** keeps your prompt and starts nothing. While a command is missing, the dialog offers only Cancel: install it, then start the flow again. A personal script is never asked about.

## How a step ends

- `then: waits`, the default: the session stops after the step's reply, and the next step starts when you click **Next step**.
- `then: goes-on`: Claude is told to end its last reply of the step with a line holding exactly `<verdikt-step-done/>`, once the skill is done and nothing is left to ask you. The next step starts as soon as a reply ends with that line. If Claude asks you a question instead, the flow waits for your answer, and goes on after the reply that ends the step.

Each next step starts a new session of the task, with a fresh conversation and its own model and effort: what a step must know of the earlier ones comes from the task's documents. The page opens the new session, and the session of an ended step links to it. Settings are frozen when the flow starts, so editing the file never changes a run under way.

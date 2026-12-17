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

## How a step ends

- `then: waits`, the default: the session stops after the step's reply, and the next step starts when you click **Next step**.
- `then: goes-on`: Claude is told to end its last reply of the step with a line holding exactly `<verdikt-step-done/>`, once the skill is done and nothing is left to ask you. The next step starts as soon as a reply ends with that line. If Claude asks you a question instead, the flow waits for your answer, and goes on after the reply that ends the step.

Each next step starts a new session of the task, with a fresh conversation and its own model and effort: what a step must know of the earlier ones comes from the task's documents. The page opens the new session, and the session of an ended step links to it. Settings are frozen when the flow starts, so editing the file never changes a run under way.

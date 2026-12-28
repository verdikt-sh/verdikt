import { AGENT_NAMES } from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";

const EVERY_AGENT = AGENT_NAMES.join(" or ");

export const FLOW_FORMAT = `# The format of a Verdikt flow

A flow is one YAML file, \`<name>.yaml\`. Its name is the file's: letters, digits, \`-\` and \`_\`, no space. The user starts it with \`/<name> <text>\`. A key the format does not have, a missing script or skill, or a wrong reference keeps the flow from starting.

## Top-level keys

- \`version: 2\`: always write it. It lets a step say where the run goes next.
- \`description:\`: one short sentence, shown in the list of flows.
- \`title:\`: the title of the task the flow starts, in quotes: \`title: "Fix #\${{ inputs.issue }}"\`. Text and \`\${{ inputs.<name> }}\` only.
- \`labels:\`: the labels of the task the flow starts, one key and its value a line: \`client: \${{ inputs.client }}\`, \`client: \${{ steps.identify.outputs.client }}\`, \`project: reports\`, or \`urgent:\` alone. A value is a text, one whole input or one whole step output, never a secret one. A flow does not start in a task that has another value for a label written as a text; an input the launch does not name takes the value of the task.
- \`inputs:\`: the values asked at launch, see below.
- \`model:\`, \`effort:\` (low, medium, high, xhigh, max, ultra, persistent; a model that lacks it takes the nearest it has) and \`permissions:\` (default, ask, accept-edits, auto, full-access): the defaults of every step. Leave out what the user did not ask for.
- \`requires: [jq, gh]\`: the commands the flow's scripts call.
- \`keep:\` (artifacts, the default, or none): what stays of the variants not kept. A step may set its own.
- \`task: false\`: runs the flow in the user's checkout. Without it, each task the flow starts gets a worktree and a branch of its own. Write it only when the user asks for it.
- \`trust-tools: true\`: the flow runs its new and changed tools without asking. It counts once it is on the repository's default branch; before that, the launch asks once. Write it only when the user asks for it.
- \`steps:\`: the list of steps, played from top to bottom.

## Inputs

Each input has a name (letters, digits and _, never \`arguments\`) and a \`type:\`, one type or a list of them: prompt (long text), text, number, switch, date, choice, list, path, member, model, file, branch, url, skill. The text typed after \`/<name>\` fills the first input. Other keys, all optional: \`label:\`, \`description:\`, \`required: true\`, \`default:\`, \`options:\` (for a choice) with \`many: true\` to take several, \`min:\` and \`max:\` (for a number), \`secret: true\`, \`suggest: ./<script>\` (offers values while typing) with \`strict: true\` to take only those.

\`type: skill\` makes the user pick a skill in a list, for a step that runs it (see \`skill:\`). It mixes with no other type, takes no \`secret:\`, and a flow that asks for one cannot be called by a \`flow:\` step.

\`\`\`yaml
version: 2
description: Fix an issue on a branch.
inputs:
  issue: { type: [url, text], label: Issue, required: true }
  depth: { type: choice, options: [quick, thorough], default: quick }
steps:
  - skill: implement
    args: Fix \${{ inputs.issue }}, \${{ inputs.depth }} review
\`\`\`

## References

Put a value in \`args:\`, in the \`with:\` of a tool, in a \`foreach:\` list, in an \`ask:\` question or after a \`flow:\` name with:

- \`\${{ inputs.<name> }}\`, and \`\${{ inputs.<name>.type }}\` for the type it was read as;
- \`$ARGUMENTS\`, the text typed after \`/<name>\`;
- \`\${{ steps.<id>.outputs.<key> }}\`, an output of an earlier step;
- \`\${{ steps.<id>.answer.<field> }}\`, a field of an earlier \`ask:\` step, or \`outcome\` for its button;
- \`\${{ item }}\` and \`\${{ item.<field> }}\`, inside a \`foreach:\` step only;
- \`\${{ steps.<id>.dir }}\` and \`\${{ steps.<id>.variants }}\`, the folder and the list of the variants of an earlier step;
- \`\${{ loop.round }}\`, how many times the run already played this step.

A reference reads an input of the flow or a step above, never a step below. A \`run:\` path and a \`tool:\` name take none.

## Steps

A step has exactly one of these keys, which says its kind: \`skill:\`, \`run:\`, \`tool:\`, \`flow:\`, \`workflow:\`, \`ask:\`, \`choose:\`, \`merge:\`. Any step takes \`id:\`, its name in references: no space, unique in the flow. Without it, a step takes the name of its skill, script or tool, the folders of a tool left out.

### \`skill:\`, an agent session

\`skill: <name>\` runs a skill the repository offers in a new session. Name only a skill that exists. To run the one the user picks at launch, write \`skill: \${{ inputs.<name> }}\` with an \`id:\`, where the input has \`type: skill\` and \`required: true\` or a \`default:\`. No other reference works in \`skill:\`. Its keys:

- \`args:\`: the text the skill gets; without it, the text typed after \`/<name>\`.
- \`then:\`: \`waits\` (the default, the user clicks Next step) or \`goes-on\` (goes on by itself once done).
- \`model:\`, \`effort:\`: for this step only. \`agent:\` is ${EVERY_AGENT}. Without it, the default agent of the device plays the step, with the model written here only when it is one of its own: name the agent when the step needs its model.
- \`session:\`: \`new\` (the default), \`reuse\` (goes on in the conversation of the skill step right before) or \`fork\` (from a copy of it).
- \`mcp: [linear]\`: MCP servers declared in the repository's \`.verdikt/mcp.yaml\`, or in \`~/.verdikt/mcp.yaml\` for the user alone.
- \`tools: [clients, stats]\`: tools for the step, each by its name or by a folder of tools. Name only what exists. The user is asked at the start about those that are new or changed, but the agent is not told about them: say in \`args:\` what to use.
- \`outputs:\`: the values it hands to the steps below.
- \`confirm: true\`: asks the user before the step starts.

A step starts with a fresh conversation: it knows nothing of what the steps before it said. Hand it what it needs through outputs, or through files of the worktree.

### \`outputs:\`

\`outputs: { pr_url: { type: url, required: true } }\`: a name (letters, digits and _) with a \`type:\` (url, text, file or summary) and, when needed, \`required: true\`, \`secret: true\`, \`show: false\` (kept off the task's header) or \`refresh: ./<script>\` (prints what the value stands for now). A session or a script records one with \`"$VERDIKT_COMMAND" output <key>=<value>\`. A step that declares outputs refuses any other key.

### \`run:\`, a script

\`run: ./<path>\` runs a file, with no agent, and always goes on by itself. The path starts with \`./\`, holds no \`..\`, and is relative to the repository's root for a flow of a repository, to \`~/.verdikt\` for a personal one. The file must exist and start with a shebang. Other keys: \`timeout: 5m\` (10m when unset), \`secrets: [SLACK_BOT_TOKEN]\` (handed as environment variables), \`outputs:\`, \`confirm:\`.

It runs in the task's worktree and reads one JSON object on stdin: \`{"inputs": {"<name>": {"value", "type"}}, "steps": {"<id>": {"outputs": {}}}, "task": {"id", "branch", "worktree", "repo"}, "item"}\`. A non-zero exit code fails the step and stops the run, unless its \`next:\` has a \`failed\` answer.

### \`tool:\`, a tool of the repository or of the user

\`tool: <folder>/<name>\` runs a tool, a script of \`.verdikt/tools\` in the repository, or of \`~/.verdikt/tools\` for the user alone, with no agent, and always goes on by itself. The name is the path of its file in that folder, without the extension; the tool of the repository wins over the user's. Name only a tool that exists. Prefer it to \`run:\` when a tool does the work already. Its keys:

- \`with:\`: its inputs by name, \`with: { client: \${{ inputs.client }}, limit: 10 }\`. Give every required input and none the tool does not declare. Write a number as a plain decimal: \`-3\` or \`0.5\`, not \`1e-7\`, \`0x10\` or \`+5\`. For a tool that declares no input, write a list of arguments: \`with: [--limit, 10]\`.
- \`confirm: true\`: asks the user before the step starts.

The header of the tool says its outputs, its secrets and its time limit, so the step takes no \`outputs:\`, \`secrets:\` nor \`timeout:\`. A later step reads its outputs as \`\${{ steps.<id>.outputs.<name> }}\`. When the header declares no output, every one the tool prints is kept and no name is checked.

### Where a step goes: \`next:\`, \`max:\`, \`on_fail:\`, \`answer:\`

A step leads to the one below it. \`next: <step id>\` or \`next: end\` changes that, and a table sends each answer to a step: \`next: { ok: review, failed: build }\`. The answer is the step's \`outcome\` output, else \`ok\` or \`failed\`; \`answer: \${{ steps.<id>.outputs.<key> }}\` reads it from an output instead. A step that goes back to an earlier one needs \`max: 3\`, how many times it may. \`on_fail: { goto: build, max: 3 }\` is short for going back only when the step fails. Every step must be reached by another.

\`\`\`yaml
version: 2
description: Implement, test, and go back until the tests pass.
steps:
  - skill: implement
    id: build
    then: goes-on
  - run: ./scripts/test.sh
    id: test
    on_fail: { goto: build, max: 3 }
  - ask: Open the pull request now?
    id: ready
    next: { open: open-pr, later: end }
  - skill: open-pr
    id: open-pr
    outputs: { pr_url: { type: url, required: true } }
\`\`\`

### \`ask:\`, a question to the user

\`ask: <question>\` stops the run until the user answers. The keys of its \`next:\` are the buttons. \`fields:\` asks values with the answer: \`fields: { reviewer: { label: Reviewer, required: true }, scope: { type: choice, options: [api, web] } }\`. \`notify: ./<script>\`, or \`notify: { run: ./<script>, with: { channel: "#ship" }, secrets: [SLACK_BOT_TOKEN] }\`, also asks through a script. It takes no other key but \`id:\` and \`max:\`.

### \`foreach:\`, one step for each item

A \`skill:\`, \`run:\`, \`tool:\`, \`flow:\` or \`workflow:\` step with \`foreach:\` plays once for each item of a list. Write the list in YAML, or give a reference to a JSON list. An item is a text, or a set of fields with a \`label:\`. The fields \`skill\`, \`agent\`, \`model\`, \`effort\`, \`args\` and \`budget\` of an item replace those of its step. \`max_parallel:\` may only be 1. When every item is done, an output of the step is the list of what each item recorded.

A \`foreach:\` step that a later \`choose:\` reads plays variants: each starts from the same files, and only the kept one stays. Such a step, unless it is a \`tool:\` step, also takes \`budget: { minutes: 30, tokens: 400000 }\` (a limit for each variant), \`keep:\`, and \`state: [.cache/bench]\` (paths git ignores that go back to the start too). Each variant writes what a judge should read in the folder \`$VERDIKT_ARTIFACTS_DIR\`.

\`workspace: own\` plays the items at the same time, each in its own worktree; a \`tool:\` step does not take it. Exactly one later step must join them: \`choose:\` with \`merge: winner\` keeps one, \`merge: all\` keeps them all.

### \`choose:\`, keep one variant

\`choose: \${{ steps.<id>.outputs }}\` names the \`foreach:\` step. Who picks:

- \`ask: <question>\` alone: the user picks;
- \`ask:\` with \`suggest: \${{ steps.<judge>.outputs }}\`: the user picks, the judge's choice preselected;
- \`answer: \${{ steps.<judge>.outputs }}\` alone: the judge picks, nobody is asked.

A judge is an earlier \`skill:\` or \`run:\` step that declares an output \`choice\`, the label of the variant it picks or a JSON list in rank order (\`[{ "label": "bold", "score": 0.8, "why": "smaller diff" }]\`), and may declare an output \`reasons\`. Tell it in its \`args:\` what to compare, and on what. \`next:\` may send each label to its own step, and \`notify:\` goes with \`ask:\`.

An A/B with a judge:

\`\`\`yaml
version: 2
description: Try a change with two models, a judge compares them, you keep one.
inputs:
  change: { type: prompt, label: What to change, required: true }
steps:
  - skill: implement
    id: try
    args: \${{ inputs.change }}
    then: goes-on
    foreach:
      - { label: careful, model: opus, effort: high }
      - { label: quick, model: sonnet, effort: low }

  - skill: compare
    id: judge
    args: >-
      Compare the variants in \${{ steps.try.dir }}: \${{ steps.try.variants }}
      They all had to do this: \${{ inputs.change }}
      Record choice, the label of the best one, and reasons, one per line.
    then: goes-on
    outputs:
      choice: { type: text, required: true }
      reasons: { type: text }

  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one goes on?
    suggest: \${{ steps.judge.outputs }}

  - skill: code-review
    id: review
\`\`\`

### \`merge: all\`, keep every part

It merges the worktrees of the nearest \`workspace: own\` step above. \`resolve: { model: opus, effort: high, always: true }\` sets the agent that resolves a conflict, and \`agent:\` there names another one, as on a \`skill:\` step.

\`\`\`yaml
version: 2
description: Build the API and the screen at the same time.
steps:
  - skill: implement
    id: parts
    args: Build \${{ item }}
    then: goes-on
    workspace: own
    foreach: [the API, the screen]
  - merge: all
  - skill: code-review
\`\`\`

### \`flow:\`, run another flow

\`flow: /<name> <text>\` plays another flow as one step; its outputs are those of the flow's last step. A flow run this way holds no \`flow:\` step itself. It takes only \`id:\`, \`foreach:\`, \`max_parallel:\` and the keys of \`next:\`.

### \`workflow:\`, run a Claude Code workflow

\`workflow: <name>\` runs the file \`<name>.js\` beside the flow, with \`args:\`. Its result is the output \`result\`. It takes no \`outputs:\`, \`session:\`, \`then:\`, \`mcp:\` nor \`workspace:\`.`;

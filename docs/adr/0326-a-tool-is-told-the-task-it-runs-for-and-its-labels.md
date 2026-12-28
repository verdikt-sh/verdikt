---
status: accepted
---

# 0326 — A tool is told the task it runs for and its labels

A tool that calls a paid API may want to count what each client costs on its own server. Only Verdikt knows which task a call is for: the caller comes from the token of a session or a step ([ADR-0307](0307-an-agent-runs-the-tools-through-the-command-of-its-session.md)), and the tool received nothing of it. This adds to [ADR-0287](0287-a-tool-is-a-script-the-repository-keeps.md) and [ADR-0297](0297-a-tool-asks-before-an-agent-or-a-step-runs-it.md), which stay accepted.

**Two variables, given to every tool that runs for a task.** `VERDIKT_TASK` holds the id of the task and `VERDIKT_TASK_LABELS` its labels as a JSON object, a label with no value as `null`, `{}` when it has none. A label set holds one value at most for each key; only when a **Label name** shows two labels under one key does the object keep the last. A tool declares nothing to get them and may ignore them. A call is for a task when an agent of its session or a step of its flow makes it, or when a person runs the tool beside the **Tool conversation** about that tool; a person who runs a tool from its page gets neither variable. A person's call is told the task without becoming the task's: it does not stop when the task stops, as before.

**Environment variables, like `VERDIKT_RUN` and `VERDIKT_STEP`.** A `run:` step reads its task in the JSON Verdikt writes to its stdin, but a tool reads nothing there: its stdin is empty and its interface is its **Tool inputs**. The names follow those a step already gets.

**The labels are read as the tool starts**, not when the call or the session began, so a label changed between two calls shows in the second. They are the labels the task shows, under their **Label name**, as in a cost report; a hidden label is left out. Verdikt's values win over a variable of the same name in the `.env` of the project or in the environment of a step.

**The label module tells the tools.** The task module already imports the tool module, and the label module the task module, so the tool module cannot import the label module. `LabelToolService` gives `ToolService.tellLabelsWith` a function that reads them, as the tasks do with `tellTasksWith`.

Verdikt does nothing else with these values: what a tool sends where is its own business.

The cost: one read of the labels of the task before each tool starts.

Rejected: an argument added to the command line, which would collide with the **Tool inputs** a tool reads; a copy of the labels taken when a session starts, which goes stale once a label changes; a header key that asks for them, a step more for a value that costs nothing to give.

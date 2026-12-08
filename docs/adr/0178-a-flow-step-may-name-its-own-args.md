---
status: accepted
---

# 0178 — A flow step may name its own args

[ADR-0175](0175-each-flow-step-starts-a-new-session-with-a-fresh-conversation.md) gave every step of a flow the same text, the one the flow was launched with. A flow that calls one skill for several phases (one skill that researches, then plans) could not tell each step which phase to play, nor a skill take a fixed instruction the user should not have to type.

This replaces, in ADR-0175, "its pending prompt `/<skill> <argument>`" and the consequence "The argument the flow was launched with is the same for every step". The rest of it stays accepted.

**A step may carry `args`, and `$ARGUMENTS` in it stands for the flow's text.** A step without `args` starts with `/<skill> <text of the flow>`, as before. A step with `args` starts with `/<skill> <args>`, each `$ARGUMENTS` replaced by the text of the flow, the way Claude Code fills a skill's own `$ARGUMENTS`; the text of the flow reaches such a step only through `$ARGUMENTS`. With no text of the flow, each `$ARGUMENTS` is dropped with the spaces around it, one space kept between two words, and a step with neither starts with `/<skill>` alone. The text of the flow is inserted as written, never read as a replacement pattern. `args` is a non-empty string once trimmed; an empty or non-string `args` is a problem of the flow file, at its line, and `args:` with no value reads as no args, like `model:`.

**The flow snapshot holds each step's args as written, and the prompt is resolved from it.** The snapshot keeps `args` with its `$ARGUMENTS` and the run's text beside it, so a step started later resolves its prompt from what the run froze; the column's JSON moves to version 2, a version 1 snapshot reading as steps with no args. The flow run read model carries each step's resolved prompt, from the same `FlowExpansionDomainService.stepStart` that starts the step, so what the page shows is what the session receives.

**The page shows the args where the step is named.** The flow strip's Next step and Open step name the skill and the start of its args, cut at 40 characters with `$ARGUMENTS` shown as `…`, and give the whole prompt in a tooltip. The step card of the Flows tab shows the args as written under the skill, wrapped. The flow chain of the Flows list still names the skills only.

Consequences: a flow file written before this reads and runs as before. A flow file that uses `args` is refused, with a problem on that key, by a Verdikt that predates it, as any unknown key is. A snapshot written by this version cannot be read by an older one.

Set aside: passing the flow's text after the step's args in every case, which gives a step no way to leave it out or place it; a template language with other placeholders, when `$ARGUMENTS` is the one Claude Code skills already use.

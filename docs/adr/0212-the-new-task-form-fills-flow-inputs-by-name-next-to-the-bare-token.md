---
status: accepted
---

# 0212 — The New task form fills flow inputs by name, next to the bare token

[ADR-0207](0207-flow-inputs-and-step-outputs-are-typed-and-a-required-output-holds-its-step.md) binds a flow's inputs from the prompt: the text after the flow token fills the first input and the others take their default. The New task form shows one control per declared input, so a launch from it must give every input, not only the first. This replaces that sentence of ADR-0207 for a launch from the form; the rest of it holds, and a prompt typed as `/<name> <text>` still binds as it says.

**A launch carries the filled inputs by name.** `task.create` and `flow.prepare` take `inputs`, a map from input name to the text of its control, or `null` for a typed prompt. With a map, the prompt is the flow token alone and `FlowInputDomainService` reads each input from the map: an empty one takes its default, a required one still empty is refused, a name the flow does not declare is refused, and text after the token next to a map is refused rather than one of them silently winning. A map whose flow the repository can no longer launch, deleted or broken since the form opened, is refused too, instead of starting a plain session with the token as its prompt.

**The flow is still found from the token.** The form knows the flow's id, but the token keeps one way to find a flow for both launches, and the run, its title and its snapshot stay what a typed launch makes.

Set aside: folding the form's values into the prompt as `/<name> <first value>`, which loses every input after the first; a new `flow.start` procedure taking the flow id, which would duplicate everything `task.create` does around the first session.

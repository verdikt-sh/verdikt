---
status: accepted
---

# 0207 — Flow inputs and step outputs are typed, and a required output holds its step

A flow names the values it takes with `inputs:`, each with one or more types, and a step names the outputs it records with `outputs:` ([ADR-0206](0206-a-script-step-records-outputs-through-a-command-channel-with-no-session.md) let only a script step record any). The text after the flow token fills the first input and the others take their default; a launch with a required input missing, or a value of none of its types, is refused before anything is created. A skill step's session now records outputs with the same agent command, through its own session token: the flow module hands the session module a sink, at start-up, that gives each session the keys its step declares and keeps what it records. This replaces the part of ADR-0206 that said a session's token cannot record an output; the rest of it holds. A value now holds 64 KiB, and a step that declares outputs refuses any other key.

Step args reach these values through `${{ inputs.<name> }}` and `${{ steps.<id>.outputs.<key> }}`, checked when the flow is read: a reference to nothing, or to a step that does not run before, is a flow problem. An output is never pasted into a prompt as text: the reference names it, and its value follows the prompt in a labelled data block, since a script or an earlier session wrote it. A `run:` path takes no reference; a script reads inputs and outputs on its standard input.

A step whose session or script ends without a required output is held: it is not done, the flow does not go on, and the page names what is missing. Rerunning it plays the same step run again, at the same round, in a new session for a skill step or its script again under the same run id; entering the value by hand records it as if the step had, and the next step starts once nothing is missing. This is hard to reverse: a held step is a state every reader of a flow run must know, a step run whose session ended and that is not done.

An input may name a suggest script, which gets what the user typed and answers the values to offer. It is frozen at the base ref by the flow module and run by the script module, in the repo's main checkout, only when the file there is that version and the user trusted it ([ADR-0044](0044-trust-keeps-the-approved-bytes-and-the-shebang-picks-the-interpreter.md)), with 5 seconds, 1 MB of output and one live run per input.

Set aside: a rerun as a new round, which would count a missing output as a loop the flow does not have; a step that fails on a missing output, which throws away the session's work for one value; pasting outputs into the prompt, which lets an earlier step's output give orders to the next session; running a suggest script in the task's worktree, which does not exist yet while the user types the launch.

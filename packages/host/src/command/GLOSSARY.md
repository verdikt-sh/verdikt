# Command

Capability: runs what a person, an agent or a script types as `verdikt`.

What a person, an agent or a script types as `verdikt`, from the words to what the host did. The commands are described by the cards of `packages/sdk`, read here, planned, judged, then run on the procedures the app itself uses (ADR-0321).

## Language

**Command card**:
What the SDK says of one procedure for the shell: the command that reaches it, its help, an example and its effect, or the reason it has none. A card of the team board is another thing.
_Avoid_: card alone, spec, descriptor, manifest

**Effect**:
What a procedure does to the user's things, one of three: it reads, it acts, or it asks the user first.
_Avoid_: permission, risk, level

**Ask rule**:
A fact that makes a procedure that acts ask the user this time, such as leaving the sandbox or a wider permission.
_Avoid_: guard, policy, condition

**Actor**:
Who runs a command: the person, the session of an agent, or the step of a flow whose script typed it. The door gives it, never the message.
_Avoid_: caller, user, client

**Command door**:
A way into the host that says who the actor is: the socket of the person, or the hook receiver with the token of a session or of a step.
_Avoid_: channel, endpoint, transport

**Runner**:
The code that turns the words of one command into a command plan. It reads, and writes nothing.
_Avoid_: handler, controller, executor

**Command plan**:
What a runner gives back: something to print, something to follow, or the list of the calls it wants the host to make.
_Avoid_: job, task, script

**Command gate**:
What decides, from the actor and the calls of a command plan, whether to go on, to ask or to refuse.
_Avoid_: firewall, permission check

**Space boundary**:
The limit that keeps a session or a step within the space of its own task, its organisation or Personal; a person has none (ADR-0338).
_Avoid_: org filter, tenant scope

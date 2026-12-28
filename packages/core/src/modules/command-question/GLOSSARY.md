# Command question

What an agent or a script asks the user before Verdikt does what its command says. The questions live in memory: they are gone when the host stops, and nothing was done (ADR-0312).

## Language

**Command question**:
The one question a command run by an agent or a script puts to the user before it goes on, with the exact calls a yes lets the host make. The same command run again joins the question still open.
_Avoid_: approval, confirmation, prompt, permission request

**Settlement**:
What came of a command question: done, denied, failed once allowed, or gone when its session or its step ended first; the user reaches it too by answering the same script in another window of the app. It carries the answer of the command, as text and as data, for the command that waits.
_Avoid_: resolution, verdict, decision

**Withdraw**:
To close the command questions of a session or a step that ended, with nothing done.
_Avoid_: cancel, expire, dismiss

**Shown**:
What the user opens to read before they answer a command question that a line cannot say: the scripts to trust, the report to post, what a step goes on with, or the details of the question.
_Avoid_: preview, details, payload

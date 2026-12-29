---
status: accepted
---

# 0336 — A notification also goes to personal tools, which can bring the answer back

A notification only reached the computer that runs Verdikt. A person away from it learnt an hour later that a flow waited for one word. Each service people want instead, a chat, a phone, a pager, has its own API, its own account and its own way to answer, and Verdikt should know none of them.

**A service is reached by a tool, never by code of Verdikt.** A tool whose header says `notifier: true` is a **Notifier tool**. It is a script the user or their agent writes, trusts and changes like any other, with its secrets kept in the same place ([ADR-0287](0287-a-tool-is-a-script-the-repository-keeps.md)). The repo of Verdikt holds no integration, and a new service costs a script.

**Only a personal tool can be one.** A notification says what every repository, session and flow of the device does. A tool of a project, changed by whoever pushes to it, would read all of it.

**Each event is chosen for each place.** A **Notification event** has one name, one group and one usual value for this device and for a tool. The user turns it on or off for each, and only what differs from the usual value is kept, so a new event arrives with its own. This replaces the five toggles of [ADR-0155](0155-the-host-decides-which-notifications-the-main-process-shows.md), whose rule stands: the host filters. A step that waits for the user and a session that needs them, one toggle in [ADR-0215](0215-a-flow-step-may-ask-the-user-or-wait-for-their-approval-and-suspends-its-run.md), are now two events.

**A tool gets what its header asks for.** The inputs `title`, `text`, `event`, `choices` and `can_reply` are filled when they are declared, and nothing is required of a header. The text is masked and cut before it leaves; while the secrets cannot be read, neither the text nor a choice does.

**The answer is what the tool prints.** A tool that declares `choices` and the output `choice` can answer a question, one that declares `can_reply` and the output `reply` can write to an agent. It runs as long as nobody answered, with no time limit, and Verdikt stops it when the answer comes from elsewhere. No port is opened, no address is public and no server sits between: the tool asks its own service. Set aside: a webhook, which needs an address on the internet, and a call of the `verdikt` command by the tool, which would give a script the right to answer anything.

**An answer brought by a tool is the user's.** A step says which tool it came through. It goes through the same path as a click, so a question answered twice keeps the first answer, and one no longer asked is dropped without a word. A choice nobody offered, or a reply the session could not take, is said on the device.

**What a tool can answer is narrower than what the window can.** It approves a step, a tool that asks before it runs and a command. It never trusts a script, never gives a secret and never answers a question that needs a value or a review. A command or a tool is offered only when the message shows all of it: its values, what it touches and what cannot be undone. A reply that starts with `/` or `!` is refused, since the agent would run it. Writing to an agent is off until the user turns it on: whoever holds the account of the service could then drive an agent. Turning an answer off also stops the tools that wait for one.

**A tool is told when the user is away, unless they say always.** Away means that the screen is locked, that nothing was typed for five minutes, or that the system cannot tell. What needs the user is held and sent once they leave. News is sent only when it came after their last move, and past a hundred held, the oldest news goes first and a question is sent rather than dropped. Some Linux desktops always say the user is there; the tool is then set to always send.

**A tool that fails loses nothing.** When the tool fails, is gone or changed since it was trusted, the device tells what the tool did not, unless it already did.

**The computer can be kept awake, when the user asks for it.** A computer that sleeps runs no agent, sends nothing and reads no answer. The preference is off at first, since it costs battery, and holds only while something works or waits.

**Consequence.** What is held is gone when Verdikt quits. A tool that waits is stopped when Verdikt quits and is not started again. The question still waits in Verdikt, and an answer given in the service after that is not read. A test stops waiting after ten minutes. At most twenty tools wait at once; past that, a notification is sent without its choices.

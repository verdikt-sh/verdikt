# Session

A session is one exchange with a coding agent inside a task, kept as a row of the host: Claude Code, the task's agent, unless the flow step it plays names another one, whose capabilities say what that agent can do; the [agent provider](../agent-provider/GLOSSARY.md) module gives the agents and their capabilities, and `agent.catalog.ts` publishes their names and the task's agent, which the flow module's domain reads (ADR-0186, ADR-0227, ADR-0326). `SessionService` creates sessions, through `SessionOpeningService`, which opens them, or turns them on again, unless the folder of their task is locked, lists those of a set of tasks, counts them, the archived ones too, reads the archived sessions apart, renames them, turns them on and off and gives the terminal module the start of one, never of an archived session (ADR-0089); `CreateSessionCommand` and `TurnSessionCommand` publish `SessionTurnedOnEvent` when a session turns on, for the task module to turn its task back on, `RenameSessionCommand` writes the title the user typed, `ViewSessionCommand` tells which session the page shows, and whether the user opened it, `MarkSessionUnreadCommand` sets the unread mark of a session, whatever its status, at the user's request (ADR-0068), and `ArchiveSessionCommand` archives a session, then turns it off, so no start slips in between, its conversation kept; archiving it again changes nothing. `SessionService.restore` clears that date and answers the session off; only the archive module calls it, to restore a session (see [Restore](../archive/GLOSSARY.md)). `SessionStartDomainService` builds the **Agent start** of a session, and the agent turns it into the arguments of its program: for `claude`, `ClaudeLaunchService` of the [Claude Code](../claude-code/GLOSSARY.md) module writes them, the theme Claude Code accepts and the agent instruction included (ADR-0059, ADR-0077); for a task picked up from another member, whose locked task folder the terminal gives `SessionService.start` through a resolver, its `--settings` deny `Edit` on that folder, which covers every file-editing tool of Claude Code, and turn on Claude Code's sandbox with that folder denied to writes and the network left open, refusing to start where the sandbox cannot run, an agent that cannot be kept out of a folder is refused with `AGENT.CANNOT_LOCK`, and `SessionService` refuses with `SessionLockNotReadyException` (`SESSION.LOCK_NOT_READY`) to start it while that folder is not known yet, rather than start it unlocked (ADR-0133); the task module hands it that same resolver once through `SessionService.lockWith`, so creating a session, turning one back on and starting one of a task put down or whose member task ended are refused before anything is written, with `SESSION.TASK_PUT_DOWN` or `SESSION.MEMBER_TASK_GONE` (ADR-0144, ADR-0145), and a session whose task ends while it is created is refused the same way and its row removed; `GetAgentInstructionQuery` gives the page that same text. `SessionService.startStep` is the step start a flow asks for: it creates a session in the previous session's task with the next step's index, model, effort, pending prompt and step instruction, and the previous session's permission mode and fast mode, then turns the previous session off; the new session's first start consumes the pending prompt (ADR-0175), and resumes the conversation of the session before, or forks it, when the step's conversation says so, that session being of the same task and its conversation put back first, and a step's first start waits in the **Conversation queue** while a claude of another session of its task with the same conversation still runs (ADR-0210, ADR-0242); `SessionReplyEndedEvent` carries the reply's last assistant message, read from the `Stop` hook report, and the index of the step the process was started for, which `SessionHooksService` keeps from the start, for the flow module to find its step-done marker (ADR-0161). Turning a session off first waits, 5 seconds at most, until its last reply is in its conversation file, which `SessionLastReplyService` reads since Claude Code writes it a moment after it reports the end of the reply (ADR-0247), then reaps its whole process tree, its conversation is kept, and every session is off once the host starts again. A session's status comes from the hook reports its Claude Code sends to the hook receiver, which `SessionHooksService` opens at the first start, and from how its process ended; `SessionStatusDomainService` is the rule, `SessionStatusService` holds each live status and the viewed session, streams the changes to the page and writes the status and the unread mark to the row (ADR-0053, ADR-0054, ADR-0068); a tool that starts clears only the pending requests of its own agent, the main agent or a subagent, as the hook report's `agent_id` names it (ADR-0167). A reply the user interrupted in Claude Code sends no hook report (Codex sends one): `SessionStatusReportService` ends it on the status report the terminal module passes from the PTY process, once nothing follows it, and never starts one (ADR-0060). `SessionReplyEndedEvent` announces each reply that ended, and `SessionFileWrittenEvent` each file a Write, an Edit or a MultiEdit of Claude Code wrote, by its absolute path, as its `PostToolUse` hook report names it, which no module hears (ADR-0169); both carry the session's task, which `SessionHooksService` keeps from the start. Every hook report, every status report that ended a reply and every end of a process is also kept as a session event, cut down and written in batches by `SessionEventLogService`, the most recent 100,000 at most (ADR-0055); nothing shows them yet. `EarlierConversationService` reads from them the conversations a session replied in before the one it has now, each with its **Conversation file** when it is inside the conversations of an agent account, for the cost module (ADR-0296), and `ConversationHoldService` the **Conversation holds** of the sessions, those alone in their conversation too, by the rule of `ConversationHoldDomainService`, which sets aside an end the events tell but contradict, with work and no prompt after it (ADR-0295). `SessionConversationService` keeps the conversation file the hook reports name, copies it beside the database at the end of a reply and at every end of the session, publishes `ConversationKeptEvent` each time a copy changed what it kept, never at the stop of the host and without waiting on who hears it, puts it back before a resume when Claude Code cleared it, and turns the session off with `SESSION.CONVERSATION_NOT_FOUND` when it has nothing to put back; a session that is off is not turned on either while it has nothing to put back, so its task is not turned back on for it (ADR-0057). `SessionService.bringConversationBack`, which only the user's resume and a restore call first, asks the conversation download for the one the organisation's server holds and puts it in place; when that server cannot be reached the session stays off, not missing, with `SESSION.CONVERSATION_UNREACHABLE`, or `SESSION.CONVERSATION_OUTDATED` when it or this app is too old (ADR-0292). A start of Claude Code first takes the agent account of its task's space, waiting while it cannot be used, and when the conversation file is under another account `SessionConversationService` copies it, with the folder beside it, to the account it starts on; a Codex session takes none (ADR-0298). `ConversationHomeService` says in which folder an account keeps its conversations, and accepts a conversation file only there. A session is titled by the first line of its prompt, and a session made for a flow step by `workflow` and the workflow's name for a workflow step, or else by the first line of its pending prompt, `/<skill> …` (ADR-0187, ADR-0248); once created, `SessionTitleService` asks once for the short title of its prompt, from the session's agent or, when it cannot print, from one that can, never for a session made for a later step nor for a prompt that is only a command, writes it while the title is still that line and the session is not made for a step, publishes `SessionTitledEvent` for the task module and streams the session's title to the page. A rename announces nothing; a short title that comes after it leaves the session its renamed title, and is still published for the task. `SessionScreenService` keeps as its session screen the last screen the terminal module passes while a session's process runs and when it ends (ADR-0257), in the host-only table `session_screen`, nothing over 256 KiB nor for an archived session, never throwing; `GetSessionScreenQuery` gives it to the page, or the end of the session's conversation, which `ConversationScreenDomainService` writes as terminal rows, when none was kept, reading the **Downloaded conversation** of the conversation download, which registers itself through `SessionService.showDownloadsOf`, once the conversation file is gone (ADR-0289), archiving a session forgets it, and `SessionService.forgetScreens` forgets those of a task's sessions for the archive module (ADR-0113). A reply whose Stop hook report is followed by no other hook report for 1.5 s is a **Finished reply**: `SessionReplyFinishService` publishes `SessionReplyFinishedEvent` with its last message, once until the next reply starts, and never while Claude Code still waits on background work (ADR-0157); a **Pending request** a hook report names publishes `SessionInputNeededEvent`, which `SessionAskDomainService` reads from the report, and so does a status report `blocked` before the first hook (ADR-0258). `SessionService.titleOf` names a session for the notification module. `SessionService.conversationsOf` names the conversation each session of a task, archived ones included, last wrote to, for the conversation upload module to send them once the task moves into an organisation. A start hands Claude Code the `--plugin-dir` of the folder `SessionPluginsService` gives, the **Agent plugin**, which the `AgentPluginPort` writes beside the database once per run of the host, rewriting only a file whose content differs, and gives no folder for when the app named no executable or the write failed, the session starting all the same; the start's environment carries the **Hook token** and the hook receiver's address, `VERDIKT_HOOK_URL`. The **Agent command** posts its sentence to the hook receiver, which hands it to `SessionHooksService` with the token; `FrictionSentenceDomainService` trims it and refuses an empty one or one over 1000 characters with a message the command prints (400), and a 21st friction of the same session within an hour with a message to report it later (429); a sentence it takes publishes `FrictionReportedEvent` with the task, the model and the Claude Code version of the start, for the friction module. Asked for diagnostics, the receiver answers what the problem report module handed `SessionService.answerHooksWith`, for the session of the token. A script step reaches the same receiver through a **Command channel**, which `SessionService.commandChannel` opens with a token tied to no session, `SessionCommandChannelService` admitting it, keeping the keys the channel recorded and revoking it at `close()`: its **Agent command** may record a **Step output** with `output key=value`, and `SessionCommandChannelService` applies the output rules of the injected `StepOutputDomainService`, which refuses a key that is not letters, digits and `_`, starts with a digit or holds over 64 characters, a key its step does not declare when it declares some, a value over 64 KiB and a 101st key, the last value of a key winning; the hook receiver only translates a refusal into its status (400, 422, 413, 429) with the message the command prints. A channel token gets no hook report, friction nor diagnostics (ADR-0206). A session's token records a **Step output** of the skill step its session plays, through the `StepOutputSink` the flow module hands to `answerHooksWith`, which gives the keys the step declares and those already recorded and keeps each new value; a session that plays no step gets 422 `Only a step of a flow records outputs: this session runs none.` (ADR-0207). The **Agent plugin** holds only its manifest, the **Agent command** and the skill that writes an issue about Verdikt, no other skill, slash command or hook, so it hides none of the project's or the user's (ADR-0182, amended by ADR-0198), and the agent instruction tells the agent to keep any friction log its project or its user already asks for beside the command (ADR-0182). A session keeps its agent in its row, a row without one reading as Claude and a name this version does not know staying as it is: that session is read, and refused with `AGENT.NOT_SET_UP` when it starts; one that no step plays needs an agent with interactive sessions (`AGENT.WITHOUT_SESSIONS`); `SessionAgentService` starts each session with its agent: Claude as above, or Codex, whose description says that it plays a step unattended, which runs `codex exec` once with nobody at its terminal, its arguments, its **Schema file** and its prompt, which names the `SKILL.md` the flow module finds through `SessionService.skillFilesWith`, coming from `CodexStartDomainService`, its instructions ending with its **Session mark**; a Codex session that already started is refused with `SESSION.RUNS_ONCE`, unless it is continued, and its hooks tell its conversation and its tokens but never its status nor its end (ADR-0329), and one whose skill has no file with `SESSION.SKILL_FILE_MISSING`. Once its process ends, its **Closing message** gives the step's outputs, each read with the output rules of `StepOutputDomainService`, so one it refuses is left out as the **Agent command** would refuse it, and the reply `SessionReplyEndedEvent` carries; a closing message that cannot be read ends the reply with no message, a failed exit ends no reply, each logged with its cause, and a session turned off reads nothing (ADR-0227). `SessionAgentService` announces each **Session end** with `SessionEndedEvent`, which carries how the program exited, except a clean exit of Codex, told by its reply, and the quit of the app (ADR-0240). `SessionSkillsService` asks an agent that answers its own skills for those of the session's folder, which the terminal gives with the start: a first `/name` of the prompt becomes the **Skill sign** of the agent when it lists that skill, and `SessionSkillCallService` finds there the skills a hook report says were typed (ADR-0330). `SessionStepStartedEvent` says once that the program of a flow step runs, for the skill use module. The command of a session and of a script step also gives the task a label, which the module that answers `answerHooksWith` with `label` writes or refuses.

A session that plays a workflow step of the flow module runs one **Workflow** with Claude Code's Workflow tool: `SessionEnvironmentService` puts the step's **Workflow copy** where its session reads it, at each start, and its start allows that tool and the reading of that copy alone, without asking. `SessionWorkflowRunService` hears each **Workflow call** in the hook reports and publishes `WorkflowRunStartedEvent` with the **Workflow run** it started, for the flow module; while a workflow run goes on, a reply that ends publishes no `SessionReplyEndedEvent`. Through `WorkflowRunPort`, which Claude Code's files answer, `SessionService.workflowEndOf` gives the **Workflow end** of a workflow run, read from Claude Code's summary of it, and the copy of a step's workflow sits where `SessionService.workflowScriptPathOf` says, and `SessionService.workflowPhasesOf` gives its **Workflow phases**, which `WorkflowJournalDomainService` reads from its **Workflow journal**; a Retry or a Restart of the step resumes the workflow run in the conversation of the step's earlier session (ADR-0229), and `workflowEndOf` reads only the summaries written since the session first started; `SessionWorkflowRunService` removes a workflow copy when the session that runs it ends, and those left when the app starts (ADR-0243).

`SessionRecordService` reads what a session leaves behind without turning it on: its row, whether its conversation can be read on this computer, and the messages of that conversation, from the conversation file or else the conversation copy, or from a **Downloaded conversation** whose file it is given (ADR-0291, ADR-0292).

## Language

**Session**:
One exchange with a coding agent inside a task.
_Avoid_: chat, run

**Closing message**:
The last message of a session run with nobody at its terminal, holding its reply and its step's outputs.
_Avoid_: headless answer, answer file, Codex output, result

**Session mark**:
The line that names a session in the instructions a Codex session starts with, so the file Codex writes of the conversation says whose it is.
_Avoid_: tag, marker, thread id

**Standalone session**:
A session of a task that plays no step of the task's flow run: the user started it, in the task's worktree, outside the flow.
_Avoid_: manual session, free session, side session

**Title**:
What a session is read by: the first non-empty line of its prompt, cut at 120 characters, then its short title, or what the user renamed it to; for a flow step's session, `workflow` and the workflow's name, or the first line of the pending prompt it was made with (ADR-0248), what it reads from an earlier step or its item shown as `…`.
_Avoid_: name, label

**Short title**:
The few words the session's own agent writes once, when its print writes titles, from a session's prompt, unless that prompt is only a command, which title it and its task; for a flow's first step they title only the task, and a later step gets none.
_Avoid_: summary, generated title

**Session status**:
Where a session stands for the user: idle, working, unread, needs input or failed, from what the agent reports and how its process ended.
_Avoid_: phase

**Unread mark**:
The user's note to come back to a session, which stands beside its session status until the user opens the session.
_Avoid_: flag, bookmark, todo

**Session state**:
Whether a session's agent may run: on, or off, its conversation kept or, when nothing is left of it here nor on the organisation's server, missing.
_Avoid_: power

**Archived**:
A session the user put away at a date, then turned off, which stays off until the user restores it, and stays off once restored; its conversation is kept (ADR-0089, ADR-0091).
_Avoid_: deleted, closed, hidden

**Wake**:
The turn of a session from off to on that the user asks for, by a click or Enter on it or by Resume, after which one start resumes its conversation.
_Avoid_: reopen, revive

**Conversation**:
What the agent keeps of a session under an id the host or the agent gives (ADR-0327), which a resume picks up.
_Avoid_: transcript, thread

**Conversation hold**:
The time a session has a conversation, until another session takes it, the session goes to another conversation or its program ends: from the start of the session when it began in that conversation, and from each prompt it is given in it. A session that came from another conversation, with `/resume`, has it only from its first prompt there, alone in it or not, and from the `/clear` when that is what began it (ADR-0295).
_Avoid_: ownership, lease

**Conversation queue**:
The starts of the sessions that share one conversation, taken one after the other. A flow step waits while the claude before it works, then a bounded time once it is idle; any other start waits only while that claude closes (ADR-0242).
_Avoid_: start lock, session queue

**Resumed conversation**:
The conversation of the session before that a session made for a step goes on from, carried on by a reuse and kept as it is by a fork, which goes on in a copy under its own id (ADR-0210).
_Avoid_: parent conversation

**Conversation file**:
The file the agent writes a conversation to, at the path its hook reports give.
_Avoid_: session file, jsonl

**Session lane**:
The lane a step session plays for its whole life, whose lane worktree and ports it works in instead of the task's (ADR-0226). A session without one works in the task's worktree.
_Avoid_: session worktree, session cwd

**Token limit**:
The most tokens a step session may spend before it is stopped, which a flow sets for a variant with a budget (ADR-0224).
_Avoid_: token quota, usage cap, token budget

**Conversation copy**:
What the host keeps of a conversation file and its tool results, to put them back before a resume, or to read them once the agent no longer has them (ADR-0291).
_Avoid_: backup, mirror

**Start**:
One execution of the agent for a session: the first opens a conversation, or resumes the resumed conversation of a session made for a step, every later one resumes it.
_Avoid_: launch, spawn

**Agent instruction**:
The fixed text Verdikt adds to the system prompt of every agent it starts, telling the agent where its documents live and which ones are data.
_Avoid_: agent text, agent prompt

**Step start**:
The move of a flow to its next step, as a new session of the same task with the step's model, effort, pending prompt and step instruction, and a fresh conversation, the conversation of the session before, or a copy of it (ADR-0210).
_Avoid_: restart, relaunch, step switch

**Pending prompt**:
The prompt a session's next start gives the agent, such as a flow step's skill with its step args or the text the flow was launched with.
_Avoid_: queued prompt, next message

**Step instruction**:
The text a step start adds to the agent instruction of a session.
_Avoid_: step prompt, flow instruction

**Session screen**:
The last screen a session's agent showed, visible rows only, taken while its process runs and as it ends, which the host keeps so the page shows it on the session while it is off.
_Avoid_: screenshot, saved screen

**Reply**:
What the agent does between a prompt and the moment it hands back to the user.
_Avoid_: turn, answer

**Hook receiver**:
The host's loopback endpoint that the agent sends a session's hook reports to, itself or through the **Agent command**, and that command its frictions, its requests for diagnostics, the step outputs of a skill step, the words of a **Tool command** and every other command of a session or a script step (ADR-0311).
_Avoid_: webhook server, listener

**Hook report**:
One event the agent sends the hook receiver about a session.
_Avoid_: hook call, ping

**Unhooked report**:
What an agent writes in its conversation file and sends no **Hook report** for, such as a reply that failed: the host reads the file while the reply goes on, and applies it like a hook report (ADR-0327).
_Avoid_: transcript event, silent failure

**Status report**:
The state `claude` writes about itself in its terminal's output: working, blocked, done or idle.
_Avoid_: status escape, OSC report

**Agent plugin**:
The Claude Code plugin the host writes on this device and hands every session, which carries the **Agent command** (ADR-0182), on the `PATH` of the agent (ADR-0315), and the skill that writes an issue about Verdikt (ADR-0198).
_Avoid_: Verdikt plugin, built-in plugin

**Agent command**:
The `verdikt` command an agent or a script step runs in its shell to do in Verdikt what the user can do there, in the user's name (ADR-0311), besides what only it does: report a friction, print the diagnostics of its session, record a step output, report a hook of Codex or Grok (ADR-0327, ADR-0328), or carry the [Tool command](../tool/GLOSSARY.md) of a session, whatever its agent, and of a script step (ADR-0307). A notify script runs it to answer its ask, and for nothing else (ADR-0217).
_Avoid_: Verdikt CLI, friction tool

**Hook token**:
The secret that proves a hook report or an **Agent command** comes from one start of a session.
_Avoid_: session key, password

**Command channel**:
The link a script step's or a notify script's **Agent command** uses to reach the host without a session.
_Avoid_: script hook, output pipe, step socket

**Awaited answer**:
One thing a session waits for its user to answer, under its own id, with the words it asks: a yes given for one never answers another (ADR-0312).
_Avoid_: open request, permission request

**Command mailbox**:
The two folders a session whose agent is kept away from the network by its sandbox uses to reach the host: it leaves each command in one as a file, and reads the answer in the other, which it cannot write (ADR-0315).
_Avoid_: queue, inbox, file socket

**Session end**:
The moment the program of a session is gone, by itself or because the session was turned off, before its first start included for a flow step (ADR-0240, ADR-0242).
_Avoid_: session exit, session death

**Finished reply**:
A reply that ended and stayed quiet for a short delay, so the user can be told it is done (ADR-0157).
_Avoid_: completed turn, done event

**Pending request**:
A permission or a question the agent, or one of its subagents, waits on the user for; it belongs to the agent that made it (ADR-0167). The **Tool question** of a tool the session runs is kept apart from these, so no hook report takes it back: the session reads as needing input while one is open, then as its hooks say (ADR-0297).
_Avoid_: blocker, pending question

**Viewed session**:
The session the page shows in a focused window; `ViewSessionCommand` publishes `SessionViewedEvent` for a session it shows, for the notification module (ADR-0168).
_Avoid_: active session, selected session, seen

**Silent**:
A session that is on without the hooks that tell its status, so it may be at work (ADR-0327).
_Avoid_: mute, unknown status

**Session event**:
One thing that happened to a session's agent, as the host kept it: a hook report, a status report that ended a reply or asked for the user before the first hook (ADR-0258), or the end of its process.
_Avoid_: log line, audit entry

**Skill call**:
A hook report that says a session called a skill: a slash command of a skill expanded in a prompt, the agent's use of its Skill tool, or a prompt that names a skill the agent lists (ADR-0330). The session module publishes it with its caller.
_Avoid_: skill run, skill invocation, slash command

**Workflow**:
A team of Claude Code agents that Claude sets to work phase after phase with its Workflow tool, the one a session of a workflow step runs.
_Avoid_: agent flow, agent team

**Workflow copy**:
The read-only copy of a workflow step's frozen workflow that the host keeps while its session runs, the only workflow that session may run (ADR-0243).
_Avoid_: placed script, workflow file

**Workflow call**:
A hook report that says a session's Claude called its Workflow tool, which names the workflow run it started.
_Avoid_: workflow invocation, workflow launch

**Workflow run**:
One run of a workflow that a session started, under an id that lets a later session of the same conversation resume it, its finished agents keeping their results (ADR-0229).
_Avoid_: workflow execution, workflow job

**Workflow end**:
How a workflow run stands: still running, completed with its result, stopped with the status it ended with, or unreadable, with the reason it can't be read.
_Avoid_: workflow result, workflow status

**Workflow journal**:
What Claude Code tells of a workflow run's agents as it goes: which agent started, in which phase, and which ended.
_Avoid_: workflow log, agent log

**Workflow phase**:
One named part of a workflow run, with its agents, running, done or stopped as the agents in it are.
_Avoid_: workflow stage, agent group

**Workflow agent**:
One agent a workflow run set to work in one of its phases, known by its label, running, done or stopped.
_Avoid_: workflow worker, phase agent

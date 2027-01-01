# Commands

<!-- Written by `pnpm commands:write` from the cards in packages/sdk/src/*.commands.ts. Do not edit it by hand. -->

Everything the app does can be done with the `verdikt` command: by you in a terminal, by an agent in its session, by a script in a flow. This page lists every command. `verdikt help` says the same, step by step, and `verdikt help "answer a comment"` finds a command by what you want.

## Install it

Settings › General › Command line installs `verdikt` for your terminal, and removes it. In a session of Verdikt it is already there. It speaks to the app, so the app must be open: `verdikt app open` starts it. `verdikt completion zsh` prints the completion of your shell.

## How it answers

- **Name things as you like**: by the end of their id, as the lists print it, or by their title.
- **In a session**, a command is about the session's own task unless you name another one.
- **Reads** changes nothing. **Acts** does it at once, and says how to undo it when it can be undone. **Asks first** deletes something, cannot be undone or gives more rights: an agent's command puts one question to you in the app and waits for your answer. Yours asks y/N in the terminal only for what cannot be undone, or takes `--yes` in a script; the rest it does at once, since you are the one who typed it: `verdikt flow trust` prints the scripts and trusts them, and `--dry-run` only prints them.
- `--json` prints data instead of text, on every command: errors and notes too, one JSON object per line.
- **A long text** can come from the standard input: write `-` in its place.
- A secret is typed apart or read from the standard input, and is never printed.

| Exit code | Meaning                                       |
| --------- | --------------------------------------------- |
| 0         | Done                                          |
| 1         | Refused, or it failed: the message says why   |
| 2         | The words are wrong: the message says how     |
| 3         | It waits for the answer of a person           |
| 4         | Verdikt is not open, or it closed meanwhile   |
| 5         | Still working when `--timeout` ended the wait |
| 130       | Interrupted                                   |

## `task`

| Command                            | What it does                                                    | Effect              | Undo                           |
| ---------------------------------- | --------------------------------------------------------------- | ------------------- | ------------------------------ |
| `task list`                        | List your tasks and what each one is doing                      | Reads               |                                |
| `task move [task]`                 | Move a task before another one in the sidebar, or to the end    | Acts                |                                |
| `task new <prompt>`                | Start a task in a worktree of its own, with its first prompt    | Acts, may ask first | `task archive <task>`          |
| `task rename [task] <title>`       | Give a task another title                                       | Acts                |                                |
| `task on [task...]`                | Turn tasks on: their scripts start, their sessions stay off     | Acts, may ask first | `task off <task>`              |
| `task off <task...>`               | Turn tasks off: their sessions and scripts stop                 | Acts                | `task on <task>`               |
| `task pin [task...]`               | Keep tasks at the top of the sidebar                            | Acts                | `task unpin <task>`            |
| `task unpin [task...]`             | Put pinned tasks back among the others                          | Acts                | `task pin <task>`              |
| `task move-to-organization <task>` | Show a personal task and its documents to an organization       | Asks first          | `task move-to-personal <task>` |
| `task move-to-personal <task>`     | Take a task back from its organization: only you see it         | Asks first          |                                |
| `task archive <task...>`           | Put tasks away: they turn off and leave the sidebar             | Acts                | `task restore <task>`          |
| `task restore [task]`              | Bring an archived task back, with its worktree                  | Acts, may ask first | `task archive <task>`          |
| `task restore-worktree [task]`     | Make the missing worktree of a task again                       | Acts, may ask first |                                |
| `task retry-worktree [task]`       | Try again to make a worktree that failed                        | Acts, may ask first |                                |
| `task board`                       | List the tasks of the members of your organization              | Reads               |                                |
| `task pick-up [task]`              | Go on with the task of a member, on this device                 | Acts, may ask first | `task put-down <task>`         |
| `task put-down [task]`             | Give up a task you picked up, its sessions are kept             | Acts                | `task pick-up <task>`          |
| `task show [task]`                 | Print a task, yours or a member's: sessions, documents and runs | Reads               |                                |

Options:

- `verdikt task list`
  - `--needs-you`: Only the tasks that wait for you
  - `--archived`: The archived tasks and sessions instead
  - `--watch`: Keep printing as it changes
- `verdikt task move [task]`
  - `--before <task>`: The task it goes before
- `verdikt task new <prompt>`
  - `--repo <repo>`: The repo it works in
  - `--input <name=value>`: An input of the flow the prompt starts with, once per input
  - `--branch <branch>`: The branch it starts from
  - `--local`: Play the local copy of the flow
  - `--without-tools`: Leave out the tools you have not trusted yet
  - `--ask-for-tools`: Have the flow ask for its tools instead of trusting them
  - `--organization <organization>`: The organization that sees it, that of your task by default; personal for none
  - `--agent <agent>`: The coding agent, one of verdikt agent list, or else the default agent
  - `--model <model>`: The model it runs on, one of verdikt agent models
  - `--effort <effort>`: low, medium, high, xhigh, max, or another level the model has
  - `--permission <mode>`: own, ask, accept-edits, auto or full-access
  - `--fast`: Turn fast mode on
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>
- `verdikt task move-to-organization <task>`
  - `--organization <organization>`: The organization
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt task move-to-personal <task>`
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt task archive <task...>`
  - `--dry-run`: Say what would happen, do nothing
- `verdikt task restore [task]`
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>
- `verdikt task restore-worktree [task]`
  - `--branch <branch>`: kept, or new-from-base for a new branch
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>
- `verdikt task board`
  - `--watch`: Keep printing as it changes
- `verdikt task pick-up [task]`
  - `--repo <repo>`: Your copy of the repo it works in
- `verdikt task show [task]`
  - `--watch`: Keep printing as it changes

Examples:

```sh
verdikt task list --needs-you
verdikt task move 7f3a --before 91ce
verdikt task new 'Fix the login page' --repo storefront
verdikt task new '/ship' --input version=2 --repo storefront
verdikt task rename 7f3a 'Fix the login page'
verdikt task on 7f3a
verdikt task off 7f3a
verdikt task pin 7f3a
verdikt task unpin 7f3a
verdikt task move-to-organization 7f3a --organization northwind
verdikt task move-to-personal 7f3a
verdikt task archive 7f3a
verdikt task restore 7f3a
verdikt task restore-worktree 7f3a --branch kept
verdikt task retry-worktree 7f3a
verdikt task board
verdikt task pick-up 7f3a
verdikt task put-down 7f3a
verdikt task show 7f3a
```

## `session`

| Command                            | What it does                                                          | Effect              | Undo                            |
| ---------------------------------- | --------------------------------------------------------------------- | ------------------- | ------------------------------- |
| `session new <prompt>`             | Start another session in a task, with its first prompt                | Acts, may ask first | `session archive <session>`     |
| `session on [session...]`          | Turn sessions on: their agent starts where it stopped                 | Acts, may ask first | `session off <session>`         |
| `session off <session...>`         | Turn sessions off: their agent stops, the conversation is kept        | Acts                | `session on <session>`          |
| `session rename [session] <title>` | Give a session another title                                          | Acts                |                                 |
| `session mark-unread [session...]` | Mark sessions unread, to come back to them                            | Acts                | `session mark-read <session>`   |
| `session mark-read [session...]`   | Clear the unread mark of sessions                                     | Acts                | `session mark-unread <session>` |
| `session send [session] <text>`    | Send a message to the agent of a session                              | Acts, may ask first |                                 |
| `session interrupt [session]`      | Stop what the agent of a session is doing, as Escape does             | Acts, may ask first |                                 |
| `session press <session> <key...>` | Press keys in a session, to answer what its screen asks               | Asks first          |                                 |
| `session archive <session...>`     | Put sessions away, their conversation is kept                         | Acts                | `session restore <session>`     |
| `session restore [session]`        | Bring an archived session back in its task                            | Acts                | `session archive <session>`     |
| `session list`                     | List the sessions of your tasks and their status                      | Reads               |                                 |
| `session instruction`              | Print what Verdikt tells every agent at its start                     | Reads               |                                 |
| `session screen [session]`         | Print the last screen of a session, a few seconds late while it works | Reads               |                                 |
| `session conversation [session]`   | Print what was said in a session, one of an archived task too         | Reads               |                                 |
| `session download [session]`       | Download the conversation of an archived task from its organization   | Acts                |                                 |

Options:

- `verdikt session new <prompt>`
  - `--agent <agent>`: The coding agent, one of verdikt agent list, or else the default agent
  - `--model <model>`: The model it runs on, one of verdikt agent models
  - `--effort <effort>`: low, medium, high, xhigh, max, or another level the model has
  - `--permission <mode>`: own, ask, accept-edits, auto or full-access
  - `--fast`: Turn fast mode on
  - `--input <name=value>`: An input of the flow the prompt starts with, once per input
  - `--local`: Play the local copy of the flow named in the prompt
  - `--without-tools`: Leave out the tools you have not trusted yet
  - `--ask-for-tools`: Have the flow ask for its tools instead of trusting them
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>
- `verdikt session send [session] <text>`
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>
- `verdikt session list`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--watch`: Keep printing as it changes
- `verdikt session instruction`
  - `--additions`: What the steps of a flow add to it
- `verdikt session conversation [session]`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt session download [session]`
  - `--task <task>`: The task, your own or the one of this folder when left out

Examples:

```sh
verdikt session new 'Review the last commit' --task 7f3a
verdikt session on 7f3a
verdikt session off 7f3a
verdikt session rename 7f3a 'Review'
verdikt session mark-unread 7f3a
verdikt session mark-read 7f3a
verdikt session send 7f3a 'Run the tests again'
verdikt session interrupt 7f3a
verdikt session press 7f3a 1 Enter
verdikt session archive 7f3a
verdikt session restore 7f3a
verdikt session list --task 7f3a
verdikt session instruction
verdikt session screen 7f3a
verdikt session conversation 7f3a --task 91ce
verdikt session download 7f3a --task 91ce
```

## `document`, `file`

| Command                         | What it does                                               | Effect     | Undo |
| ------------------------------- | ---------------------------------------------------------- | ---------- | ---- |
| `document list`                 | List the documents of a task, and those its variants wrote | Reads      |      |
| `document read <document>`      | Print a document of a task, yours or a member's            | Reads      |      |
| `document delete <document...>` | Delete documents from the folder of a task                 | Asks first |      |
| `document sharing`              | List the documents of a task its organization does not get | Reads      |      |
| `document link <document>`      | Print the link that opens a document for your colleagues   | Reads      |      |
| `file read <file>`              | Print a file of the worktree of a task                     | Reads      |      |
| `file list`                     | List the files of the worktree of a task                   | Reads      |      |

Options:

- `verdikt document list`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--watch`: Keep printing as it changes
- `verdikt document read <document>`
  - `--path`: Print where the document is instead
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt document delete <document...>`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt document sharing`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt document link <document>`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt file read <file>`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt file list`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--watch`: Keep printing as it changes

Examples:

```sh
verdikt document list --task 7f3a
verdikt document read plan.md --task 7f3a
verdikt document delete notes.md --task 7f3a
verdikt document sharing --task 7f3a
verdikt document link plan.md --task 7f3a
verdikt file read src/login.ts --task 7f3a
verdikt file list --task 7f3a
```

## `comment`

| Command                         | What it does                                                 | Effect              | Undo                            |
| ------------------------------- | ------------------------------------------------------------ | ------------------- | ------------------------------- |
| `comment list [document]`       | List the comments on the documents of a task                 | Reads               |                                 |
| `comment add <document> <text>` | Comment on a document, one of its lines or some of its words | Acts                | `comment delete <comment>`      |
| `comment reply <thread> <text>` | Answer a comment thread of a document                        | Acts                | `comment delete <comment>`      |
| `comment edit <comment> <text>` | Write one of your comments again                             | Acts, may ask first |                                 |
| `comment delete <comment...>`   | Delete comments you wrote                                    | Asks first          |                                 |
| `comment resolve <thread...>`   | Mark comment threads as settled                              | Acts                | `comment reopen <thread>`       |
| `comment reopen <thread...>`    | Open settled comment threads again                           | Acts                | `comment resolve <thread>`      |
| `comment mark-read [thread...]` | Mark comment threads read, or all those of a task            | Acts                | `comment mark-unread <comment>` |
| `comment mark-unread <comment>` | Mark a comment unread, to come back to it                    | Acts                | `comment mark-read <thread>`    |

Options:

- `verdikt comment list [document]`
  - `--unread`: Only what you have not read, in every task
  - `--resolved`: The resolved ones too
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt comment add <document> <text>`
  - `--quote <words>`: The words of the document it is about
  - `--line <number>`: The line it is about, or where the quoted words are; plan.md:12 says it too
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt comment delete <comment...>`
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt comment mark-read [thread...]`
  - `--all`: Every thread of the task
  - `--document <document>`: With --all, only this document
  - `--task <task>`: The task, your own or the one of this folder when left out

Examples:

```sh
verdikt comment list plan.md --task 7f3a
verdikt comment add plan.md 'Which date?' --quote 'next week'
verdikt comment add plan.md:12 'Which date?'
verdikt comment reply 7f3a 'Fixed in the last commit'
verdikt comment edit 7f3a 'Friday, not Thursday'
verdikt comment delete 7f3a
verdikt comment resolve 7f3a
verdikt comment reopen 7f3a
verdikt comment mark-read --all --task 7f3a
verdikt comment mark-unread 7f3a
```

## `search`

| Command             | What it does                                                             | Effect | Undo |
| ------------------- | ------------------------------------------------------------------------ | ------ | ---- |
| `search <words...>` | Find tasks, sessions, repos and flows by name, documents by name or text | Reads  |      |

Examples:

```sh
verdikt search login
```

## `flow`

| Command                               | What it does                                                      | Effect              | Undo                 |
| ------------------------------------- | ----------------------------------------------------------------- | ------------------- | -------------------- |
| `flow change <flow> <request>`        | Ask an agent to change a flow, in a task of its own               | Acts, may ask first |                      |
| `flow write <name> <request>`         | Ask an agent to write a new flow, in a task of its own            | Acts, may ask first |                      |
| `flow test <flow> <step>`             | Try the script of one step of a flow, outside any run             | Acts, may ask first |                      |
| `flow list`                           | List the flows you can play, of your projects and your own        | Reads               |                      |
| `flow show <flow>`                    | Print a flow: its inputs, its steps and what is wrong with it     | Reads               |                      |
| `flow open <flow>`                    | Open the file of a flow in your editor                            | Acts, may ask first |                      |
| `flow ready <flow>`                   | Say what a flow still needs before it can start                   | Reads               |                      |
| `flow create <name>`                  | Create the file of a new flow and open it                         | Acts, may ask first | `flow delete <flow>` |
| `flow diff <flow>`                    | Print what the local copy of a flow changes                       | Reads               |                      |
| `flow discard <flow>`                 | Throw away the local changes of a flow                            | Asks first          |                      |
| `flow delete <flow>`                  | Delete the files of a flow                                        | Asks first          |                      |
| `flow trust [flow]`                   | Allow the scripts and tools of a flow, or those of a repo, to run | Asks first          |                      |
| `flow suggest <flow> <input> [query]` | List what a flow suggests for one of its inputs                   | Acts, may ask first |                      |
| `flow check <flow>`                   | Check the file of a flow you are writing, inside a session        | Reads               |                      |
| `flow answer`                         | Give back the answer of a person, for a notify script only        | Acts                |                      |

Options:

- `verdikt flow change <flow> <request>`
  - `--model <model>`: The model it runs on, one of verdikt agent models
  - `--effort <effort>`: low, medium, high, xhigh, max, or another level the model has
  - `--permission <mode>`: own, ask, accept-edits, auto or full-access
  - `--fast`: Turn fast mode on
- `verdikt flow write <name> <request>`
  - `--repo <repo>`: The repo of a project flow
  - `--personal`: Write a personal flow instead of a project one
  - `--from <flow>`: The flow it starts from
  - `--model <model>`: The model it runs on, one of verdikt agent models
  - `--effort <effort>`: low, medium, high, xhigh, max, or another level the model has
  - `--permission <mode>`: own, ask, accept-edits, auto or full-access
  - `--fast`: Turn fast mode on
- `verdikt flow test <flow> <step>`
  - `--input <name=value>`: A value the script reads, once per value
  - `--trust`: Trust the script first
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>
- `verdikt flow list`
  - `--repo <repo>`: Only the flows of a repo
  - `--watch`: Keep printing as it changes
- `verdikt flow show <flow>`
  - `--local`: The local copy instead of the one on the base branch
  - `--repo <repo>`: The repo it is read from
  - `--branch <branch>`: The branch it is read from
- `verdikt flow ready <flow>`
  - `--repo <repo>`: The repo it would play in
  - `--input <name=value>`: An input of the flow, once per input
  - `--branch <branch>`: The branch it would start from
  - `--local`: Use the local copy of the flow
- `verdikt flow create <name>`
  - `--repo <repo>`: The repo of a project flow
  - `--personal`: Create a personal flow instead of a project one
- `verdikt flow diff <flow>`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt flow discard <flow>`
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt flow delete <flow>`
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt flow trust [flow]`
  - `--repo <repo>`: The repo it would play in
  - `--input <name=value>`: An input of the flow, once per input
  - `--branch <branch>`: The branch it would start from
  - `--local`: Use the local copy of the flow
  - `--dry-run`: Say what would happen, do nothing
- `verdikt flow suggest <flow> <input> [query]`
  - `--repo <repo>`: The repo it would play in
  - `--branch <branch>`: The branch it would start from
- `verdikt flow answer`
  - `--ask <id>`: The question that was notified
  - `--choice <choice>`: The choice they made
  - `--by <who>`: Who answered
  - `--via <where>`: Where they answered
  - `--note <text>`: What they added

Examples:

```sh
verdikt flow change ship 'Add a review step'
verdikt flow write release 'Build, test and publish'
verdikt flow test ship build --wait
verdikt flow list --repo storefront
verdikt flow show ship
verdikt flow open ship
verdikt flow ready ship --repo storefront
verdikt flow create release --repo storefront
verdikt flow diff ship
verdikt flow discard ship
verdikt flow delete release
verdikt flow trust ship --repo storefront
verdikt flow suggest ship client acme
verdikt flow check ship
verdikt flow answer --ask 7f3a --choice yes
```

## `tool`

| Command                           | What it does                                                     | Effect              | Undo                 |
| --------------------------------- | ---------------------------------------------------------------- | ------------------- | -------------------- |
| `tool write <name> <request>`     | Ask an agent to write a new tool, in a task of its own           | Acts, may ask first |                      |
| `tool change <tool> <request>`    | Ask an agent to change a tool, in a task of its own              | Acts, may ask first |                      |
| `tool list [folder...]`           | List the tools you can run, of your projects and your own        | Reads               |                      |
| `tool show <tool>`                | Print a tool: its inputs, its outputs, its script                | Reads               |                      |
| `tool guide`                      | Print how a tool is written                                      | Reads               |                      |
| `tool create <name>`              | Create the file of a new tool and open it                        | Acts, may ask first | `tool delete <tool>` |
| `tool open <tool>`                | Open the script of a tool in your editor                         | Acts, may ask first |                      |
| `tool delete <tool>`              | Delete the script of a tool                                      | Asks first          |                      |
| `tool run <tool> [args...]`       | Run a tool and print its result; its inputs follow its name      | Acts, may ask first |                      |
| `tool wait <call>`                | Wait for the end of a call and print its result                  | Reads               |                      |
| `tool stop <call>`                | Stop a call that runs                                            | Acts                |                      |
| `tool calls [tool]`               | List the last calls of a tool, of a task or of every tool        | Reads               |                      |
| `tool questions`                  | List what the tools wait for you to answer                       | Reads               |                      |
| `tool answer <question> <answer>` | Answer yes or no to what a tool asks, for a person only          | Asks first          |                      |
| `tool check [tool]`               | Say what is wrong with a tool, or with any of them; runs nothing | Reads               |                      |

Options:

- `verdikt tool write <name> <request>`
  - `--repo <repo>`: The repo of a project tool
  - `--personal`: Write a personal tool instead of a project one
  - `--model <model>`: The model it runs on, one of verdikt agent models
  - `--effort <effort>`: low, medium, high, xhigh, max, or another level the model has
  - `--permission <mode>`: own, ask, accept-edits, auto or full-access
  - `--fast`: Turn fast mode on
- `verdikt tool change <tool> <request>`
  - `--repo <repo>`: The repo the tool is of
  - `--personal`: Your personal tool of that name
  - `--model <model>`: The model it runs on, one of verdikt agent models
  - `--effort <effort>`: low, medium, high, xhigh, max, or another level the model has
  - `--permission <mode>`: own, ask, accept-edits, auto or full-access
  - `--fast`: Turn fast mode on
- `verdikt tool list [folder...]`
  - `--repo <repo>`: Only the tools of a repo
  - `--watch`: Keep printing as it changes
- `verdikt tool show <tool>`
  - `--repo <repo>`: The repo the tool is of
  - `--personal`: Your personal tool, when a repo has one of that name
- `verdikt tool create <name>`
  - `--repo <repo>`: The repo of a project tool
  - `--personal`: Create a personal tool instead of a project one
- `verdikt tool open <tool>`
  - `--repo <repo>`: The repo the tool is of
  - `--personal`: Your personal tool, when a repo has one of that name
  - `--folder`: Show it in its folder instead
- `verdikt tool delete <tool>`
  - `--repo <repo>`: The repo the tool is of
  - `--personal`: Your personal tool, when a repo has one of that name
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt tool run <tool> [args...]`
  - `--repo <repo>`: The repo the tool is of
  - `--personal`: Your personal tool, when a repo has one of that name
  - `--trust`: Trust it first: write it before the name of the tool
- `verdikt tool calls [tool]`
  - `--repo <repo>`: The repo the tool is of
  - `--personal`: Your personal tool, when a repo has one of that name
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt tool questions`
  - `--watch`: Keep printing as it changes
- `verdikt tool answer <question> <answer>`
  - `--keep`: Keep trusting it while the agent of the task changes it
  - `--yes`: Say yes to what was shown, without the y/N question
- `verdikt tool check [tool]`
  - `--repo <repo>`: The repo the tool is of
  - `--personal`: Your personal tools only

Examples:

```sh
verdikt tool write videos/resize 'Resize a video to a width'
verdikt tool change videos/resize 'Keep the sound'
verdikt tool list --repo storefront
verdikt tool show videos/resize
verdikt tool guide
verdikt tool create videos/resize --repo storefront
verdikt tool open videos/resize
verdikt tool delete videos/resize
verdikt tool run videos/resize --width 320
verdikt tool run --trust videos/resize --width 320
verdikt tool wait 7f3a
verdikt tool stop 7f3a
verdikt tool calls videos/resize
verdikt tool questions
verdikt tool answer 7f3a yes
verdikt tool check videos/resize
```

## `run`, `step`

| Command                                             | What it does                                                         | Effect              | Undo               |
| --------------------------------------------------- | -------------------------------------------------------------------- | ------------------- | ------------------ |
| `run logs [run]`                                    | List the scripts a run played and how each one ended                 | Reads               |                    |
| `run list`                                          | List the runs of a task, or of all of them                           | Reads               |                    |
| `run show [run]`                                    | Print a run and each of its steps                                    | Reads               |                    |
| `run watch`                                         | Follow the runs as they move, until you stop it                      | Reads               |                    |
| `run next`                                          | Go on to the next step of the run of a session                       | Acts, may ask first |                    |
| `run restart <step>`                                | Go back to an earlier step and its files, and play on from there     | Acts, may ask first |                    |
| `run pause [run]`                                   | Hold a run after the step that plays                                 | Acts                | `run resume <run>` |
| `run resume <run>`                                  | Let a paused run go on                                               | Asks first          |                    |
| `run again [run]`                                   | Play a run again, keeping the steps nothing changed for              | Acts, may ask first | `run stop <run>`   |
| `run stop [run]`                                    | End a run as canceled; run restart can play it again from a step     | Acts, may ask first |                    |
| `run leave-out <step> <lane>`                       | Go on with a merge without the lane left in conflict                 | Asks first          |                    |
| `run code [run]`                                    | List the files a run changed, or the code of each run of a task      | Reads               |                    |
| `run diff <run> <file>`                             | Print what a run changed in a file                                   | Reads               |                    |
| `run work-from <run>`                               | Give the worktree of a task the code of one of its runs              | Acts, may ask first |                    |
| `run conflict`                                      | List the files still in conflict in a task                           | Reads               |                    |
| `run put-back-merge`                                | Take back a merge that ended in conflict                             | Asks first          |                    |
| `run choose-version <step> <lane> <file> <version>` | Choose the version kept of a file in conflict: before, lane or as-is | Asks first          |                    |
| `step logs <step>`                                  | Print what the script of a step wrote                                | Reads               |                    |
| `step refresh <step> <output>`                      | Ask again for the state of an output, such as a pull request         | Acts, may ask first |                    |
| `step show <step>`                                  | Print a step of a run: its state, outputs and what it waits for      | Reads               |                    |
| `step phases <step>`                                | List the phases of a step that plays a workflow                      | Reads               |                    |
| `step enter <step> <output> <value>`                | Give by hand an output a step did not produce                        | Asks first          |                    |
| `step rerun <step>`                                 | Play the last step again: it failed, or its result is not right      | Acts, may ask first |                    |
| `step round <step>`                                 | Allow one more round to a loop that reached its limit                | Asks first          |                    |
| `step answer <step> <answer>`                       | Answer the question a step asks                                      | Asks first          |                    |
| `step approve <step>`                               | Approve a step that waits for a person                               | Asks first          |                    |
| `step reject <step>`                                | Refuse a step that waits for a person                                | Asks first          |                    |
| `step continue <step>`                              | Go on in the conversation of a step that stopped                     | Acts, may ask first |                    |
| `step skip <step>`                                  | Go past a step without what it was to do                             | Asks first          |                    |
| `step trust`                                        | Allow the scripts that hold back the step of a session to run        | Asks first          |                    |

Options:

- `verdikt run logs [run]`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt run list`
  - `--all`: The runs of every task, from a session too
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt run show [run]`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--session <session>`: The session, your own when left out
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>
- `verdikt run watch`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt run next`
  - `--session <session>`: The session, your own when left out
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>
- `verdikt run restart <step>`
  - `--args <text>`: Other arguments for that step
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--run <run>`: The run, the latest of the task when left out
  - `--dry-run`: Say what would happen, do nothing
- `verdikt run pause [run]`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt run again [run]`
  - `--local`: Use the local copy of the flow
  - `--modified`: Use the flow as changed in the worktree of the task
  - `--trust`: Trust the scripts and tools it asks for first
  - `--without-tools`: Leave out the tools you have not trusted yet
  - `--ask-for-tools`: Have the flow ask for its tools instead of trusting them
  - `--from <step>`: With variants, the step it starts from, the first by default
  - `--goal <text>`: With variants, another goal than the run had
  - `--variant <variant>`: Play this variant, known or new; the others keep their result
  - `--without <variant>`: Leave this variant out
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>
  - `--dry-run`: Say what would happen, do nothing
- `verdikt run stop [run]`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt run leave-out <step> <lane>`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--run <run>`: The run, the latest of the task when left out
- `verdikt run code [run]`
  - `--before-restart <number>`: The run as it was before this restart, from 1
  - `--against <run>`: Compare with another run, not with the start of the task
  - `--against-restart <number>`: Compare with that run as it was before this restart, from 1
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt run diff <run> <file>`
  - `--before-restart <number>`: The run as it was before this restart, from 1
  - `--against <run>`: Compare with another run, not with the start of the task
  - `--against-restart <number>`: Compare with that run as it was before this restart, from 1
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt run work-from <run>`
  - `--before-restart <number>`: The run as it was before this restart, from 1
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--dry-run`: Say what would happen, do nothing
- `verdikt run conflict`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt run put-back-merge`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt run choose-version <step> <lane> <file> <version>`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--run <run>`: The run, the latest of the task when left out
- `verdikt step logs <step>`
  - `--attempt <number>`: An earlier attempt
  - `--round <number>`: An earlier round of a step in a loop, the latest by default
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--run <run>`: The run, the latest of the task when left out
  - `--watch`: Keep printing as it changes
- `verdikt step refresh <step> <output>`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--run <run>`: The run, the latest of the task when left out
- `verdikt step show <step>`
  - `--round <number>`: An earlier round of a step in a loop, the latest by default
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--run <run>`: The run, the latest of the task when left out
- `verdikt step phases <step>`
  - `--round <number>`: An earlier round of a step in a loop, the latest by default
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--run <run>`: The run, the latest of the task when left out
- `verdikt step enter <step> <output> <value>`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--run <run>`: The run, the latest of the task when left out
- `verdikt step rerun <step>`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--run <run>`: The run, the latest of the task when left out
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>
- `verdikt step round <step>`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--run <run>`: The run, the latest of the task when left out
- `verdikt step answer <step> <answer>`
  - `--field <name=value>`: A field of the answer, once per field
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--run <run>`: The run, the latest of the task when left out
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>
- `verdikt step approve <step>`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--run <run>`: The run, the latest of the task when left out
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>
- `verdikt step reject <step>`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--run <run>`: The run, the latest of the task when left out
- `verdikt step continue <step>`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--run <run>`: The run, the latest of the task when left out
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>
- `verdikt step skip <step>`
  - `--to <step>`: The step to go to
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--run <run>`: The run, the latest of the task when left out
- `verdikt step trust`
  - `--session <session>`: The session, your own when left out

Examples:

```sh
verdikt run logs 7f3a
verdikt run list --task 7f3a
verdikt run show 7f3a
verdikt run watch --task 7f3a
verdikt run next --session 7f3a
verdikt run restart build --run 7f3a
verdikt run pause 7f3a
verdikt run resume 7f3a
verdikt run again 7f3a
verdikt run stop 7f3a
verdikt run leave-out join b --run 7f3a
verdikt run code 7f3a
verdikt run diff 7f3a src/login.ts
verdikt run work-from 7f3a
verdikt run conflict --task 7f3a
verdikt run put-back-merge --task 7f3a
verdikt run choose-version join b logo.png lane --run 7f3a
verdikt step logs build --run 7f3a
verdikt step refresh publish pr --run 7f3a
verdikt step show build --run 7f3a
verdikt step phases review --run 7f3a
verdikt step enter publish url https://example.com
verdikt step rerun build --run 7f3a
verdikt step round review --run 7f3a
verdikt step answer publish yes --run 7f3a
verdikt step approve publish --run 7f3a
verdikt step reject publish --run 7f3a
verdikt step continue build --run 7f3a
verdikt step skip publish --run 7f3a
verdikt step trust --session 7f3a
```

## `label`, `cost`

| Command                     | What it does                                                         | Effect     | Undo |
| --------------------------- | -------------------------------------------------------------------- | ---------- | ---- |
| `label show`                | Show the labels of a task, and who set each                          | Reads      |      |
| `label list`                | List the labels your tasks carry, and on how many tasks              | Reads      |      |
| `label set <label...>`      | Say what a task is for, as key=value or a key, over the value it had | Acts       |      |
| `label remove <key...>`     | Take labels off a task, by their keys                                | Acts       |      |
| `label rename <label> <to>` | Rename a label or its value on every task that has it                | Asks first |      |
| `label hide <label>`        | Remove a label from every task that has it                           | Asks first |      |
| `cost report`               | Print what the agents cost over a period, grouped as you ask         | Reads      |      |
| `cost show`                 | Print what a task cost, in all and by session                        | Reads      |      |

Options:

- `verdikt label show`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--watch`: Keep printing as it changes
- `verdikt label list`
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt label set <label...>`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt label remove <key...>`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt label rename <label> <to>`
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt label hide <label>`
  - `--organization <name>`: The organization, the one shown when left out
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt cost report`
  - `--period <period>`: 7d, 30d, 90d, 1y or all
  - `--from <day>`: The first day instead, as 2026-12-01
  - `--to <day>`: The last day, today by default
  - `--by <group>`: task, session, work, flow, step, skill, model, agent, member, organization, repo, day, week, month or label:<key>
  - `--largest <group>`: Name the largest part of each row, by this group
  - `--only <group=value>`: Only this value of a group, none for what has none
  - `--filters`: The groups and their values you can filter by instead
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt cost show`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--watch`: Keep printing as it changes

Examples:

```sh
verdikt label show --task 7f3a
verdikt label list
verdikt label set client=acme project=site
verdikt label set internal --task 7f3a
verdikt label remove client --task 7f3a
verdikt label rename client=acme 'client=Acme Corp'
verdikt label rename urgent priority
verdikt label hide client=test
verdikt cost report --period 30d --by label:client
verdikt cost report --by flow --only label:client=acme --from 2026-12-01
verdikt cost show --task 7f3a
```

## `automation`

| Command                                  | What it does                                                        | Effect              | Undo                             |
| ---------------------------------------- | ------------------------------------------------------------------- | ------------------- | -------------------------------- |
| `automation list`                        | List your automations, their next run and what the last one did     | Reads               |                                  |
| `automation show <automation>`           | Show an automation, what it is given and what keeps it from running | Reads               |                                  |
| `automation create <name> <flow> <cron>` | Have this device start a flow on a schedule                         | Acts, may ask first | `automation delete <automation>` |
| `automation change <automation>`         | Change the name, the flow, the inputs or the schedule               | Acts, may ask first |                                  |
| `automation on <automation>`             | Turn an automation on: this device starts it on its schedule        | Acts, may ask first | `automation off <automation>`    |
| `automation off <automation>`            | Turn an automation off: its schedule starts nothing                 | Acts                | `automation on <automation>`     |
| `automation delete <automation>`         | Delete an automation, the tasks it started stay                     | Asks first          |                                  |
| `automation run <automation>`            | Start an automation now, out of its schedule                        | Acts, may ask first |                                  |
| `automation runs <automation>`           | List the runs of an automation and what became of each              | Reads               |                                  |
| `automation approve <automation>`        | Trust the scripts that hold a run of an automation, and start it    | Asks first          |                                  |
| `automation skip <automation>`           | Set aside the run of an automation that waits to start              | Acts                |                                  |
| `automation preview <cron>`              | Say when a schedule would run next                                  | Reads               |                                  |
| `automation archived [automation]`       | List the archived runs of your automations, or of one               | Reads               |                                  |

Options:

- `verdikt automation list`
  - `--watch`: Keep printing as it changes
- `verdikt automation show <automation>`
  - `--watch`: Keep printing as it changes
- `verdikt automation create <name> <flow> <cron>`
  - `--repo <repo>`: The repo it works in
  - `--input <name=value>`: An input of the flow, once per input
  - `--text <text>`: What to work on, for a flow that asks for a text
  - `--organization <organization>`: The organization that sees its tasks, that of your task by default; personal for none
- `verdikt automation change <automation>`
  - `--name <name>`: Its new name
  - `--flow <flow>`: The flow it starts
  - `--cron <cron>`: When it runs, as the 5 fields of a cron
  - `--repo <repo>`: The repo it works in
  - `--input <name=value>`: An input of the flow, once per input
  - `--text <text>`: What to work on, for a flow that asks for a text
- `verdikt automation delete <automation>`
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt automation run <automation>`
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>
- `verdikt automation runs <automation>`
  - `--all`: Every run, not only the last 50
- `verdikt automation archived [automation]`
  - `--search <words>`: Only the runs that hold these words

Examples:

```sh
verdikt automation list
verdikt automation show 'Client report'
verdikt automation create 'Client report' report '0 8 * * 1-5' --input client=acme
verdikt automation change 'Client report' --cron '0 9 * * 1'
verdikt automation on 'Client report'
verdikt automation off 'Client report'
verdikt automation delete 'Client report'
verdikt automation run 'Client report' --wait
verdikt automation runs 'Client report'
verdikt automation approve 'Client report'
verdikt automation skip 'Client report'
verdikt automation preview '0 8 * * 1-5'
verdikt automation archived 'Client report'
```

## `variant`

| Command                         | What it does                                  | Effect | Undo |
| ------------------------------- | --------------------------------------------- | ------ | ---- |
| `variant changes <step>`        | List the files each variant of a step changed | Reads  |      |
| `variant diff <variant> <file>` | Print what a variant changed in a file        | Reads  |      |

Options:

- `verdikt variant changes <step>`
  - `--variant <variant>`: Only this variant
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt variant diff <variant> <file>`
  - `--task <task>`: The task, your own or the one of this folder when left out

Examples:

```sh
verdikt variant changes build --task 7f3a
verdikt variant diff build/b src/login.ts --task 7f3a
```

## `script`

| Command                   | What it does                                                 | Effect              | Undo                   |
| ------------------------- | ------------------------------------------------------------ | ------------------- | ---------------------- |
| `script show <script>`    | Print the launch or teardown script of a task and its state  | Reads               |                        |
| `script logs <script>`    | Print what a script of a task wrote                          | Reads               |                        |
| `script run <script>`     | Run the launch or teardown script of a task                  | Acts, may ask first | `script stop <script>` |
| `script trust <script>`   | Allow a script of a task to run on this device               | Asks first          |                        |
| `script decline <script>` | Refuse a script that asks to run                             | Asks first          |                        |
| `script stop <script>`    | Stop a script of a task that runs                            | Acts                | `script run <script>`  |
| `script list`             | List the scripts that run now and their ports                | Reads               |                        |
| `script trusted`          | List the scripts, tools and MCP servers you trusted, by repo | Reads               |                        |
| `script revoke [repo]`    | Stop trusting every script, tool and MCP server of a repo    | Acts                |                        |

Options:

- `verdikt script show <script>`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt script logs <script>`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--watch`: Keep printing as it changes
- `verdikt script run <script>`
  - `--task <task>`: The task, your own or the one of this folder when left out
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>
- `verdikt script trust <script>`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt script decline <script>`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt script stop <script>`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt script list`
  - `--watch`: Keep printing as it changes
- `verdikt script revoke [repo]`
  - `--personal`: Your personal tools and servers instead of a repo

Examples:

```sh
verdikt script show launch --task 7f3a
verdikt script logs launch --task 7f3a
verdikt script run launch --task 7f3a
verdikt script trust launch --task 7f3a
verdikt script decline launch --task 7f3a
verdikt script stop launch --task 7f3a
verdikt script list
verdikt script trusted
verdikt script revoke storefront
```

## `repo`, `skill`

| Command                           | What it does                                                      | Effect | Undo                     |
| --------------------------------- | ----------------------------------------------------------------- | ------ | ------------------------ |
| `repo list`                       | List the repos Verdikt works in                                   | Reads  |                          |
| `repo add [folder]`               | Add the git repo of a folder, the current one by default          | Acts   | `repo disconnect <repo>` |
| `repo disconnect <repo>`          | Take a repo out of Verdikt, its folder stays as it is             | Acts   | `repo add <folder>`      |
| `repo branches [repo]`            | List the branches a task can start from                           | Reads  |                          |
| `repo start-from <repo> <branch>` | Choose the branch the tasks of a repo start from                  | Acts   |                          |
| `skill list`                      | List the skills an agent finds in a repo, yours and the project's | Reads  |                          |

Options:

- `verdikt repo add [folder]`
  - `--pick`: Choose the folder in the app instead
- `verdikt skill list`
  - `--repo <repo>`: The repo, the one of the task by default
  - `--agent <agent>`: The coding agent, one of verdikt agent list, or else the default agent
  - `--task <task>`: The task, your own or the one of this folder when left out

Examples:

```sh
verdikt repo list
verdikt repo add ~/code/storefront
verdikt repo disconnect storefront
verdikt repo branches storefront
verdikt repo start-from storefront origin/main
verdikt skill list --repo storefront
```

## `agent`, `account`

| Command                         | What it does                                                   | Effect              | Undo |
| ------------------------------- | -------------------------------------------------------------- | ------------------- | ---- |
| `agent list`                    | List the agents installed on this device and their version     | Reads               |      |
| `agent models`                  | List the models a session can run on                           | Reads               |      |
| `account list`                  | List the agent accounts of this device and who works with each | Reads               |      |
| `account add`                   | Add an agent account by signing in to it in the browser        | Acts, may ask first |      |
| `account sign-in <account>`     | Sign in again to an agent account, in the browser              | Acts, may ask first |      |
| `account remove <account>`      | Sign an agent account out and take it off this device          | Asks first          |      |
| `account use <account> [space]` | Choose the agent account of Personal or of an organization     | Asks first          |      |

Options:

- `verdikt agent models`
  - `--agent <agent>`: The coding agent, one of verdikt agent list, or else the default agent
  - `--fresh`: Ask the agent again instead of what it last said
- `verdikt account add`
  - `--agent <agent>`: The coding agent, one of verdikt agent list, or else the default agent
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>
- `verdikt account sign-in <account>`
  - `--code <code>`: The code the browser showed, for the sign-in that runs
  - `--cancel`: Give up the sign-in that runs
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>
- `verdikt account remove <account>`
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt account use <account> [space]`
  - `--running <keep|restart|each>`: What the sessions that run on another account do
  - `--session <session>`: The session, your own when left out

Examples:

```sh
verdikt agent list
verdikt agent models
verdikt agent models --agent codex
verdikt account list
verdikt account add --wait
verdikt account add --agent codex
verdikt account sign-in ada@example.com --wait
verdikt account remove ada@example.com
verdikt account use ada@example.com personal
verdikt account use ada@example.com northwind --running restart
verdikt account use ada@example.com --session 7f3a
```

## `organization`, `member`

| Command                                  | What it does                                                              | Effect     | Undo                                     |
| ---------------------------------------- | ------------------------------------------------------------------------- | ---------- | ---------------------------------------- |
| `organization disconnect <organization>` | Leave an organization on this device: its copies are deleted here         | Asks first |                                          |
| `organization list`                      | List the organizations this device is connected to                        | Reads      |                                          |
| `organization connect <address> <email>` | Connect this device to an organization, the password typed apart          | Asks first | `organization disconnect <organization>` |
| `organization check <organization>`      | Try to reach the server of an organization again                          | Acts       |                                          |
| `organization join [link]`               | Join an organization, or reset a password, with a link you got            | Asks first |                                          |
| `organization updates`                   | Say which servers you administer have a newer version, and what it breaks | Reads      |                                          |
| `organization update <organization>`     | Update the server of an organization to the newest stable version         | Asks first |                                          |
| `member rename-me <name>`                | Change the name the members of an organization see                        | Acts       |                                          |
| `member list`                            | List the members of an organization and their role                        | Reads      |                                          |
| `member remove <member>`                 | Remove a member from an organization and sign their devices out           | Asks first |                                          |
| `member reset-password <member>`         | End the password of a member and sign their devices out                   | Asks first |                                          |
| `member invite`                          | Print a link that lets one person join an organization                    | Asks first | `member revoke-link <link>`              |
| `member reset-link <member>`             | Print a link that lets a member choose a new password                     | Asks first | `member revoke-link <link>`              |
| `member revoke-link <link>`              | End an invitation or a reset link before it is used                       | Asks first |                                          |

Options:

- `verdikt organization disconnect <organization>`
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt organization join [link]`
  - `--name <name>`: The name others see
  - `--email <email>`: The email of the account
  - `--cancel`: Forget the link that waits
- `verdikt organization update <organization>`
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt member rename-me <name>`
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt member list`
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt member remove <member>`
  - `--organization <name>`: The organization, the one shown when left out
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt member reset-password <member>`
  - `--organization <name>`: The organization, the one shown when left out
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt member invite`
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt member reset-link <member>`
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt member revoke-link <link>`
  - `--organization <name>`: The organization, the one shown when left out
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same

Examples:

```sh
verdikt organization disconnect northwind
verdikt organization list
verdikt organization connect verdikt.example.com ada@example.com
verdikt organization check northwind
verdikt organization join 'https://verdikt.example.com/invite/k7Qm2x9R'
verdikt organization updates
verdikt organization update northwind
verdikt member rename-me 'Ada Lovelace'
verdikt member list
verdikt member remove sam@example.com
verdikt member reset-password sam@example.com
verdikt member invite
verdikt member reset-link sam@example.com
verdikt member revoke-link 7f3a
```

## `device`, `sync`

| Command                    | What it does                                                   | Effect     | Undo |
| -------------------------- | -------------------------------------------------------------- | ---------- | ---- |
| `device list`              | List the devices signed in with your account                   | Reads      |      |
| `device sign-out <device>` | Sign one of your devices out of an organization                | Asks first |      |
| `sync status`              | Say whether your tasks are up to date with your organizations  | Reads      |      |
| `sync unsent`              | List the changes your organizations did not receive, and why   | Reads      |      |
| `sync show <change>`       | Print the text of a change that was not sent, to keep a copy   | Reads      |      |
| `sync retry [change]`      | Try again to send one change that was not sent, or all of them | Acts       |      |
| `sync dismiss <change>`    | Forget a change that nothing can send again                    | Asks first |      |
| `sync now`                 | Send and fetch what changed now                                | Acts       |      |

Options:

- `verdikt device list`
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt device sign-out <device>`
  - `--organization <name>`: The organization, the one shown when left out
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt sync status`
  - `--watch`: Keep printing as it changes
- `verdikt sync unsent`
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt sync retry [change]`
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt sync dismiss <change>`
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt sync now`
  - `--organization <name>`: The organization, the one shown when left out

Examples:

```sh
verdikt device list
verdikt device sign-out 7f3a
verdikt sync status
verdikt sync unsent
verdikt sync show 7f3a
verdikt sync retry
verdikt sync retry 7f3a
verdikt sync dismiss 7f3a
verdikt sync now
```

## `secret`, `mcp`

| Command                       | What it does                                                   | Effect              | Undo                   |
| ----------------------------- | -------------------------------------------------------------- | ------------------- | ---------------------- |
| `secret list`                 | List the names of the secrets flows can use, never their value | Reads               |                        |
| `secret set <name>`           | Keep a secret for flows, its value typed out of sight          | Asks first          | `secret delete <name>` |
| `secret delete <name>`        | Delete a secret from this device                               | Asks first          |                        |
| `secret keep-in-file`         | Keep secrets in a private file, when there is no keychain      | Asks first          |                        |
| `mcp sign-in <server> [flow]` | Sign in, in the browser, to an MCP server a flow needs         | Acts, may ask first |                        |

Options:

- `verdikt secret set <name>`
  - `--flow <flow>`: A flow that may use it, every one for a new secret by default
  - `--tool <tool>`: A tool that may use it, beside those that already do
  - `--every-flow`: Let every flow use a secret kept for some
  - `--stdin`: Read the value from standard input
- `verdikt secret delete <name>`
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt mcp sign-in <server> [flow]`
  - `--repo <repo>`: The repo the flow would play in
  - `--input <name=value>`: An input of the flow, once per input
  - `--run <run>`: The run, the latest of the task when left out
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>

Examples:

```sh
verdikt secret list
verdikt secret set NPM_TOKEN --flow release
verdikt secret delete NPM_TOKEN
verdikt secret keep-in-file
verdikt mcp sign-in linear ship --repo storefront
```

## `insights`, `storage`

| Command                               | What it does                                                       | Effect     | Undo |
| ------------------------------------- | ------------------------------------------------------------------ | ---------- | ---- |
| `insights frictions`                  | List what slowed agents down                                       | Reads      |      |
| `insights conversations`              | Count the conversations by member and by repo                      | Reads      |      |
| `insights comments`                   | Count the comments by member and by document                       | Reads      |      |
| `insights skills`                     | Count which skills and flows are used, and by whom                 | Reads      |      |
| `insights overview`                   | Print the figures of an organization over a period                 | Reads      |      |
| `insights load`                       | Print the load tasks put on the devices                            | Reads      |      |
| `insights storage`                    | Print what the server of an organization stores                    | Reads      |      |
| `storage policies`                    | Print what the server of an organization keeps, and how long       | Reads      |      |
| `storage keep <kind>`                 | Choose what the server keeps, it erases what is older              | Asks first |      |
| `storage undo <kind>`                 | Undo a deletion the server has not done yet                        | Acts       |      |
| `storage limit <size>`                | Limit what the server keeps in all, none for no limit              | Asks first |      |
| `storage status`                      | Say whether the server of an organization runs out of room         | Reads      |      |
| `storage list`                        | Print what Verdikt keeps on this device, and its size              | Reads      |      |
| `storage items [kind]`                | List what is kept, the largest first                               | Reads      |      |
| `storage settings`                    | Print what this device keeps and what it sends                     | Reads      |      |
| `storage set <setting> <value>`       | Change what this device keeps or sends, inherit for the default    | Asks first |      |
| `storage pending`                     | List the removals that wait, and when each happens                 | Reads      |      |
| `storage cancel <removal>`            | Cancel a removal that waits, by its id                             | Acts       |      |
| `storage free <group...>`             | Remove custom-rules, backups, caches or member-documents           | Asks first |      |
| `storage remove <kind> <item...>`     | Remove what is kept from this device, by the ids of storage items  | Asks first |      |
| `storage bring-back <kind> <item...>` | Bring back what is only on the server, by the ids of storage items | Acts       |      |
| `storage moves`                       | Say what moves to the server, and why the rest stays               | Reads      |      |
| `storage clear`                       | Empty the caches of Verdikt on this device                         | Acts       |      |
| `storage sends`                       | Print what an organization requires its members to send            | Reads      |      |
| `storage require <kind> <rule>`       | Set what members send: required, choice or never                   | Asks first |      |

Options:

- `verdikt insights frictions`
  - `--period <period>`: 7d, 30d, 90d or 1y
  - `--repo <repo>`: Only this repo
  - `--member <member>`: Only this member
  - `--search <words>`: Only the ones with these words
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt insights conversations`
  - `--period <period>`: 7d, 30d, 90d or 1y
  - `--repo <repo>`: Only this repo
  - `--member <member>`: Only this member
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt insights comments`
  - `--period <period>`: 7d, 30d, 90d or 1y
  - `--repo <repo>`: Only this repo
  - `--member <member>`: Only this member
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt insights skills`
  - `--period <period>`: 7d, 30d, 90d or 1y
  - `--repo <repo>`: Only this repo
  - `--member <member>`: Only this member
  - `--level <level>`: Only the skills of this level
  - `--caller <caller>`: person, flow or agent
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt insights overview`
  - `--period <period>`: 7d, 30d, 90d or 1y
  - `--repo <repo>`: Only this repo
  - `--member <member>`: Only this member
  - `--filters`: The members and repos you can filter by instead
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt insights load`
  - `--period <period>`: 7d, 30d, 90d or 1y
  - `--repo <repo>`: Only this repo
  - `--member <member>`: Only this member
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt insights storage`
  - `--period <period>`: 7d, 30d, 90d or 1y
  - `--whose`: Whose it is: by member, repo and task
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt storage policies`
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt storage keep <kind>`
  - `--days <days>`: Erase what is older than this
  - `--bytes <bytes>`: Erase the oldest beyond this size
  - `--forever`: Keep everything
  - `--nothing`: Keep none of it from now on, and erase it all
  - `--organization <name>`: The organization, the one shown when left out
  - `--dry-run`: Say what would happen, do nothing
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt storage undo <kind>`
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt storage limit <size>`
  - `--organization <name>`: The organization, the one shown when left out
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt storage status`
  - `--watch`: Keep printing as it changes
- `verdikt storage items [kind]`
  - `--search <words>`: Only the ones with these words
  - `--from <cursor>`: The next page, by the cursor given
  - `--personal`: Only what your Personal tasks keep
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt storage set <setting> <value>`
  - `--personal`: Only for your Personal tasks
  - `--organization <name>`: The organization, the one shown when left out
  - `--dry-run`: Say what would happen, do nothing
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt storage free <group...>`
  - `--dry-run`: Say what would happen, do nothing
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt storage remove <kind> <item...>`
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt storage sends`
  - `--members`: Whether each member sends it, for who manages it
  - `--organization <name>`: The organization, the one shown when left out
- `verdikt storage require <kind> <rule>`
  - `--organization <name>`: The organization, the one shown when left out

Examples:

```sh
verdikt insights frictions --period 30d
verdikt insights conversations --period 30d
verdikt insights comments --period 30d
verdikt insights skills --period 30d
verdikt insights overview --period 30d
verdikt insights load --period 7d
verdikt insights storage
verdikt storage policies
verdikt storage keep conversations --days 90 --dry-run
verdikt storage undo conversations
verdikt storage limit 200GB
verdikt storage status
verdikt storage list
verdikt storage items conversations
verdikt storage settings
verdikt storage set documentDays 30
verdikt storage set send-conversations off
verdikt storage pending
verdikt storage cancel 7f3a
verdikt storage free caches backups --dry-run
verdikt storage remove run-code 7f3a
verdikt storage bring-back conversations 7f3a
verdikt storage moves
verdikt storage clear
verdikt storage sends --members
verdikt storage require conversations choice
```

## `preference`, `shortcut`

| Command                         | What it does                                                    | Effect              | Undo |
| ------------------------------- | --------------------------------------------------------------- | ------------------- | ---- |
| `preference list`               | List your settings and their values                             | Reads               |      |
| `preference set <name> <value>` | Change a setting                                                | Acts, may ask first |      |
| `preference theme <theme>`      | Choose the colors of the app                                    | Acts                |      |
| `shortcut list`                 | List the keyboard shortcuts of the app, their id and their keys | Reads               |      |
| `shortcut set <id> <keys>`      | Give a shortcut other keys, or none                             | Acts                |      |
| `shortcut reset [id]`           | Give a shortcut its first keys back, or all of them             | Acts                |      |

Options:

- `verdikt preference set <name> <value>`
  - `--agent <agent>`: The coding agent, one of verdikt agent list, or else the default agent

Examples:

```sh
verdikt preference list
verdikt preference set effort high
verdikt preference set notificationSound off
verdikt preference theme dark
verdikt shortcut list
verdikt shortcut set command-menu cmd+j
verdikt shortcut reset command-menu
```

## `open`

| Command                           | What it does                                              | Effect              | Undo |
| --------------------------------- | --------------------------------------------------------- | ------------------- | ---- |
| `open list`                       | List the apps a task or a file can open in                | Reads               |      |
| `open set <name> [shell-command]` | Add a command of your own to the apps a task opens in     | Acts, may ask first |      |
| `open move <app>`                 | Move an app in the list, to the end or before another one | Acts                |      |
| `open task <app>`                 | Open the worktree of a task in another app                | Acts, may ask first |      |
| `open file <file>`                | Open a file of a task in another app                      | Acts, may ask first |      |

Options:

- `verdikt open set <name> [shell-command]`
  - `--rename <name>`: Give your own command another name
  - `--hide`: Hide the app of this name instead
  - `--show`: Show again the app of this name instead
  - `--remove`: Take your own command of this name out instead
- `verdikt open move <app>`
  - `--before <app>`: The app it goes before
- `verdikt open task <app>`
  - `--task <task>`: The task, your own or the one of this folder when left out
- `verdikt open file <file>`
  - `--with <app>`: editor, default-app or file-manager
  - `--task <task>`: The task, your own or the one of this folder when left out

Examples:

```sh
verdikt open list
verdikt open set 'Git UI' 'gitui -d {path}'
verdikt open move cursor --before 'Git UI'
verdikt open task cursor --task 7f3a
verdikt open file src/login.ts --with editor
```

## `app`, `update`, `version`

| Command           | What it does                                                      | Effect     | Undo |
| ----------------- | ----------------------------------------------------------------- | ---------- | ---- |
| `app move`        | Move Verdikt to the Applications folder, which restarts it        | Asks first |      |
| `app quit`        | Quit Verdikt: every session and script stops                      | Asks first |      |
| `app show [task]` | Bring the window to the front, on a task, a session or a document | Acts       |      |
| `app open`        | Start Verdikt, for a person only                                  | Acts       |      |
| `update check`    | Look for a newer version of Verdikt now                           | Reads      |      |
| `update install`  | Install the newer version, which restarts Verdikt                 | Asks first |      |
| `version`         | Print the version of Verdikt, and the newer one when there is one | Reads      |      |

Options:

- `verdikt app move`
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt app quit`
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt app show [task]`
  - `--document <document>`: A document of the task
  - `--session <session>`: The session, your own when left out
- `verdikt update install`
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same

Examples:

```sh
verdikt app move
verdikt app quit
verdikt app show 7f3a
verdikt app open
verdikt update check
verdikt update install
verdikt version
```

## `notification`, `export`

| Command                            | What it does                                                             | Effect | Undo |
| ---------------------------------- | ------------------------------------------------------------------------ | ------ | ---- |
| `notification status`              | Say whether the system lets Verdikt notify you                           | Reads  |      |
| `notification test`                | Send yourself a test notification                                        | Acts   |      |
| `notification list`                | List what Verdikt notifies you of, on this device and through your tools | Reads  |      |
| `notification set <event> <value>` | Turn a notification on or off, on this device or for a tool              | Acts   |      |
| `notification open-settings`       | Open the notification settings of the system                             | Acts   |      |
| `export create`                    | Export your tasks, documents and comments in one archive                 | Acts   |      |
| `export reveal <export>`           | Show an export in the file manager                                       | Acts   |      |

Options:

- `verdikt notification set <event> <value>`
  - `--tool <tool>`: Change it for a tool that receives notifications

Examples:

```sh
verdikt notification status
verdikt notification test
verdikt notification list
verdikt notification set comment off
verdikt notification set flow-failed on --tool phone/notify
verdikt notification open-settings
verdikt export create
verdikt export reveal verdikt-export-2026-12-26.zip
```

## `report`, `diagnostics`

| Command                 | What it does                                                | Effect     | Undo |
| ----------------------- | ----------------------------------------------------------- | ---------- | ---- |
| `report create <words>` | Report a problem of Verdikt or propose something, in public | Asks first |      |
| `diagnostics`           | Print what helps to understand a problem of Verdikt         | Reads      |      |

Options:

- `verdikt report create <words>`
  - `--title <title>`: The title, written for you by default
  - `--feature`: A proposal rather than a problem
  - `--diagnostics`: Attach the diagnostics
  - `--as-is`: Publish your own words, not what an agent writes from them
  - `--browser`: Print the address of the filled form instead
  - `--session <session>`: The session, your own when left out
  - `--yes`: Do it without the y/N question, for a script. An agent is asked all the same
- `verdikt diagnostics`
  - `--session <session>`: The session, your own when left out

Examples:

```sh
verdikt report create 'The sidebar flickers' --diagnostics
verdikt diagnostics
```

## `question`

| Command                               | What it does                                               | Effect     | Undo |
| ------------------------------------- | ---------------------------------------------------------- | ---------- | ---- |
| `question list`                       | List what agents and scripts asked and nobody answered yet | Reads      |      |
| `question answer <question> <answer>` | Answer yes or no to what an agent asked, for a person only | Asks first |      |
| `question show <question>`            | Print a question an agent asked, and what came of it       | Reads      |      |

Options:

- `verdikt question list`
  - `--watch`: Keep printing as it changes
- `verdikt question answer <question> <answer>`
  - `--yes`: Say yes to what was shown, without the y/N question
- `verdikt question show <question>`
  - `--wait`: Wait for the end, up to --timeout <90s, 30m>

Examples:

```sh
verdikt question list
verdikt question answer 7f3a yes
verdikt question show 7f3a --wait
```

## `command-line`

| Command                | What it does                                                       | Effect     | Undo                   |
| ---------------------- | ------------------------------------------------------------------ | ---------- | ---------------------- |
| `command-line status`  | Say whether this command is installed for your terminal, and where | Reads      |                        |
| `command-line install` | Install this command for your terminal                             | Asks first | `command-line remove`  |
| `command-line remove`  | Remove this command from your terminal                             | Asks first | `command-line install` |

Examples:

```sh
verdikt command-line status
verdikt command-line install
verdikt command-line remove
```

## `friction`, `output`

| Command               | What it does                                                      | Effect | Undo |
| --------------------- | ----------------------------------------------------------------- | ------ | ---- |
| `friction <words...>` | Say in one sentence what slowed you down, inside a session        | Acts   |      |
| `output <outputs...>` | Give the outputs of the step you play, inside a session or a step | Acts   |      |

Examples:

```sh
verdikt friction 'the tests need a database nobody documents'
verdikt output url=https://example.com
```

## `help`

| Command           | What it does                                                 | Effect | Undo |
| ----------------- | ------------------------------------------------------------ | ------ | ---- |
| `help [words...]` | Say what can be done and how, or find a command by its words | Reads  |      |

Examples:

```sh
verdikt help comment
```

## `completion`

| Command              | What it does                                     | Effect | Undo |
| -------------------- | ------------------------------------------------ | ------ | ---- |
| `completion <shell>` | Print the completion script of zsh, bash or fish | Reads  |      |

Examples:

```sh
verdikt completion zsh
echo 'source <(verdikt completion zsh)' >> ~/.zshrc
echo 'eval "$(verdikt completion bash)"' >> ~/.bashrc
verdikt completion fish > ~/.config/fish/completions/verdikt.fish
```

## What has no command, and why

| In the app                         | Why                                                                                                             |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `system.watchCommandWrites`        | Tells the window to read again after a command wrote                                                            |
| `terminal.open`                    | Opens a terminal the window draws; `session on` starts a session without one                                    |
| `terminal.resize`                  | Follows the size of the terminal the window draws                                                               |
| `terminal.attach`                  | Gives the window the keystrokes and the drawing of a terminal; `session screen` prints it                       |
| `terminal.close`                   | Closes a terminal the window draws; `session off` stops a session                                               |
| `task.watchRestore`                | Draws each step of a restore as it goes; `task restore --wait` waits for its end                                |
| `session.view`                     | Says which session the window shows, which drives its unread marks                                              |
| `repo.taskStart`                   | Says which branch the New task dialog starts from when it opens beside a task; a command names it with --branch |
| `sync.announcement`                | Counts what a first sync would send, which nothing asks for today                                               |
| `agentProvider.signIn`             | Fills the line of an agent in the settings, beside the command that signs it in                                 |
| `server.listSignedOut`             | Names, for the screens, the organizations this device was signed out of                                         |
| `serverUpdate.acknowledge`         | it closes the notice of an update that ended in the sidebar                                                     |
| `script.stepTest`                  | Reads a test already played, for a screen opened again; `flow test` prints its own as it plays                  |
| `comment.countOpen`                | Counts the open comments of each document for a badge; `comment list` reads them                                |
| `checkpoint.putBackSeen`           | Closes the notice of the task page that says Verdikt put the files back                                         |
| `deviceStorage.previewCustomRules` | Shows what the rules on a file or folder name match                                                             |
| `deviceStorage.watchChanges`       | Tells the screens which part of the storage to read again                                                       |
| `deviceStorage.onlyOnServer`       | Asked by the window before it leaves a server; storage moves says it                                            |
| `team.warmTask`                    | a page asks for it before a member's task is opened                                                             |
| `notification.addTool`             | Trusts a script and lets it answer for the person, who decides it in the window                                 |
| `notification.changeTool`          | Lets a tool answer or prompt for the person, who decides it in the window                                       |
| `notification.removeTool`          | Goes with adding a tool, which only the window does                                                             |
| `notification.testTool`            | The answer to the test shows on the page of the tool                                                            |
| `notification.sent`                | Fills the page of the tool; `tool calls` lists the calls of a tool                                              |
| `taskPanel.list`                   | Says which tabs the panel of a task has open on this window                                                     |
| `taskPanel.keep`                   | Remembers the tabs and the scroll of the panel of a task                                                        |
| `tool.files`                       | Fills the list a file input is picked from; a shell completes the path itself                                   |
| `tool.watchCalls`                  | Only tells the window to read its list again; `tool wait` follows a call                                        |
| `tool.watchTaskCalls`              | Only tells the window to read its list again; `tool wait` follows a call                                        |
| `agentAccount.watchOverview`       | Keeps the accounts the page shows up to date.                                                                   |
| `automation.watchShownTask`        | Says which task a window shows, so that its run is not archived under the eyes of its reader                    |
| `label.undoNames`                  | Puts back what the last rename of a window changed, with what that window kept of it                            |
| `verdikt:app-link-request`         | Asks for the link that opened the app and waits for the window                                                  |
| `verdikt:host-port-request`        | Hands the window the port it speaks to the host through                                                         |
| `verdikt:host-extra-port-request`  | Hands the window one more port to the host                                                                      |
| `verdikt:host-restart-request`     | Starts the host again when it is gone, and the host is who answers a command; `app open` does it                |
| `verdikt:shortcut-recording`       | Lets the window hear the keys of a shortcut being recorded; `preference set shortcuts` changes them             |
| `verdikt:typing-ready`             | Says the window can take the keys typed while it opened                                                         |
| `platform`                         | Tells the page which system it runs on                                                                          |
| `pathOfFile`                       | Finds the path of a file dropped on the window                                                                  |

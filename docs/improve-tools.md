# Improve your tools with a flow

`/improve-tools` is an example flow. Each time you launch it, it reads what went wrong with the [tools](flows.md#a-tool-step) of a repository in the last seven days, fixes them or adds one, checks them all, and asks you one question: **Keep these changes?**

Verdikt does not ship it as a flow of its own. You add it, and from then on it is files of your repository, which you read and change like any others.

## Add it

1. On the Flows page, press **New flow** and choose **A repository**, then the one that has the tools.
2. In **Start from**, choose **Example**. The page lists the files `/improve-tools` is made of.
3. Press **Add to** followed by the name of the repository.

```text
.verdikt/flows/improve-tools.yaml      the flow: its steps, and the question
.claude/skills/improve-tools/SKILL.md  what Claude reads, and what it may change
.claude/skills/open-pr/SKILL.md        how the pull request is opened
scripts/note-tools.sh                  notes the tools as they are before Claude works
scripts/check-tools.sh                 checks every tool, and ends the flow when none changed
scripts/drop-tools.sh                  puts the tools back when you drop the changes
```

Verdikt writes them in your checkout, on the branch it is on, and pushes nothing. A file that is already there stays as it is: when you have a skill named open-pr, the flow uses yours. When the repository already has a flow named `/improve-tools`, nothing is added.

You can launch the flow at once, from your local copy. Commit the files to share it.

## What it does

1. **Note.** A script notes the tools as they are, with the changes you had not committed, staged or not. While a merge is under way, the flow stops here: finish it, then launch the flow again.
2. **Read, then fix.** Claude runs `"$VERDIKT_COMMAND" tool runs --failed --since 7d`, which lists the runs of the repository's tools that failed on this computer, with why, and the frictions the agents reported there. It prefers a clearer first sentence or error message, then a fix in the script, then a new tool. It changes files of `.verdikt/tools` only, tries what it changed, and writes `changes.md` in the documents of the task: what changed and why.
3. **Check.** A script runs `"$VERDIKT_COMMAND" tool check` on every tool, and compares them with what was noted, whether Claude committed or not. When no tool changed, the flow ends there, with no question. A new tool that git ignores is not compared: the log names it.
4. **Keep these changes?** You read the summary, and `changes.md` beside it.
   - **Keep** commits the tools and opens a pull request, so that your team reviews the scripts like any code.
   - **Drop them** puts the files back as they were noted, what was staged included, and removes the new ones. A file that git ignored before Claude worked is never removed. What you changed yourself while the question was open stays as it is, a file or a folder you put in the place of a tool included, and the log says so. When Claude committed, its commits stay on the branch and the files are put back without a commit. When a commit came while the question was open, the step fails and puts nothing back.

The log of the step says how to read again what it dropped. The scripts need bash, 3.2 or later, and git.

## Why it asks nothing about the scripts

The flow says `trust-tools: true`, so the tools it writes run without a question while it works: you review them once, at the end and in the pull request. Until the flow is on the main branch of your remote, its launch asks once whether it may. Outside the flow, the tools it changed are still new to you: see [A flow that trusts its tools](flows.md#a-flow-that-trusts-its-tools). A tool that says `confirm:` still asks.

## Make it yours

Change the text of the improve-tools skill to say what matters in your repository, such as a folder to leave alone, or `--since 7d` for another period: `36h`, `2w` or a date, as `2026-12-01`. Launch `/improve-tools` with a text, such as `/improve-tools the searches that find nothing`, to say what to look at first.

---
status: accepted
---

# 0198 — Claude drafts a report, and the agent plugin carries one skill

Most people describe a problem in one sentence, where a maintainer needs steps, an expected result and a check that nobody reported it before (#256). Claude can write the first two and make the check, from the words and the Diagnostics of the report. An agent in a session can also be asked to report a problem of Verdikt, and knows neither the format nor the way to get the Diagnostics.

**Claude writes by default, and the user can send as is.** The raw draft is on screen at once, and Claude's sections join it when they come. What the user already edited is never overwritten, unless they go Back and Claude writes that text again, which drops their edit; their own words are never rewritten, and a print that fails leaves the raw draft. "Create issue" waits for Claude, or for the click that sends the report as is. Closing the report kills the print.

**The writer is the first installed agent that can print, and is named.** Claude is the first one that could. The host says which agent writes, so the app and the `verdikt` command name the same one. When no installed agent can print, neither offers a choice nor waits, and the words go as they are.

**A report takes two prints, apart from the titles.** The first writes the draft and the words to search; the second, when the search found something, names which issues found are about the same problem. They have their own queue, so a report of a minute never holds back the title of a new session.

**The prints of a report are isolated.** Added to what every print already refuses, its tools, hooks and MCP servers, such a print runs in safe mode, with the user's settings alone and from the root folder, so no project's `CLAUDE.md`, plugin or skill joins it. A Claude Code that refuses one of these flags writes no report: an isolated print is never retried with fewer.

**Cleaned text leaves the device before the last click.** ADR-0197 lets nothing be published before that click, which still holds: the prints keep nothing and the searches only read. But Claude's servers receive the user's words and the Diagnostics, as they do all an agent reads, and GitHub receives the words searched. The host cleans each of them again right before, whatever the page sent; the words searched, which Claude wrote from cleaned text, are then reduced to plain words and go through the user's own `gh`. A user who wants none of it picks "Send as is" before the review, for one report or in Settings: no print runs and nothing is searched. Without a signed-in `gh`, nothing is searched and the report says so.

**What comes back is data.** An issue found is untrusted text: Claude reads it with no tool, and answers numbers, of which only those found are kept. The issue posted names a possible duplicate by its number alone, so a title written by a stranger never mentions anyone in the user's name.

**The agent plugin carries one skill.** This amends [ADR-0182](0182-agents-report-frictions-through-a-plugin-the-host-writes.md), whose plugin held only its manifest and the command; the rest of it stands. Its skill writes an issue about Verdikt itself, the same text that instructs the first print and that this repository's contributors get from `.claude/skills/`, held equal by a spec. ADR-0182 refused a skill so as to hide none of the project's or the user's: Claude Code names a plugin's skill under the plugin's own name, so this one hides none either, and its description keeps it to Verdikt. The plugin still has no slash command of its own and no hook. No review dialog stands before an agent's issue, so the skill holds that line: nothing reaches GitHub, neither a search nor an image, before the user saw the title, the whole text and the images and agreed.

**The agent command gives the Diagnostics.** `"$VERDIKT_COMMAND" diagnostics` asks the hook receiver, with the session's hook token, and prints the cleaned Diagnostics of that session. The session module cannot import the problem report module, which already imports it: the problem report module hands it the answer at start.

Consequences: a report costs up to two prints of the user's Claude plan, and says so by naming Claude as its writer. An installation whose managed policy refuses to leave its MCP servers out gets no writing. A skill text changed in one place fails a spec until the other follows.

Set aside: letting Claude run `gh` itself, which would give a tool to a process that reads untrusted text; a search on what the user typed as they type it, which would send their words before they asked for anything; the Anthropic API, which needs a key Verdikt does not hold.

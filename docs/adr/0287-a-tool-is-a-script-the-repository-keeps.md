---
status: accepted
---

# 0287 — A tool is a script the repository keeps

A team has scripts that search, publish or measure, and an agent or a flow should run them without being told each time where they are and what they take. A **Tool** is such a script, kept where it is used: a file of `.verdikt/tools` in the repo, reviewed and versioned with the code, or of `~/.verdikt/tools` for the user alone. Verdikt stores nothing of it. The files are the only truth, read again when they change.

**The path is the name.** `.verdikt/tools/videos/search.py` is `videos/search`. In a repo, its tool wins over a personal one of the same name, and the list says so on both. Two files of one folder that would give one name are a problem, and neither runs. A folder named `new` or `edit` is one too, since the app has pages there. A file or a folder that starts with `_` is a **Helper**: never a tool, but code the tools beside it and below it may load. Hidden files, `node_modules`, `__pycache__`, files that are no script, files over 256 KiB or not in UTF-8, and symbolic links out of the folder are left out.

**The first comment is the declaration.** Its first sentence describes the tool, and its YAML lines `inputs:`, `outputs:`, `secrets:`, `confirm:` and `timeout:` say the rest. None is required, so an existing script is a tool as it is. What cannot be read is a problem with its line, never a silent default: a header with a problem counts as one that asks before each run, so a mistyped `confirm:` never means that nothing is asked.

**A tool is trusted with its helpers.** The user approves one text, the script followed by every helper of its folder and of the folders above it, up to the tools folder, kept by the trust module under `tool:<name>` as any script is ([ADR-0044](0044-trust-keeps-the-approved-bytes-and-the-shebang-picks-the-interpreter.md)). A changed helper asks again for each tool it can reach. A helper that cannot be shown, because it is binary, too big or a link out of the folder, is named in the text, with its fingerprint when its bytes were read. A helper written in `node_modules` or `__pycache__` is not covered, so what runs a tool must not let it load code from there that it did not write itself.

**A tool runs from its place, and answers on its standard output.** This is an exception to two decisions, which stay accepted for the rest. A flow freezes a private copy of its scripts at launch ([ADR-0204](0204-a-flow-step-runs-a-script-frozen-at-launch.md)), but a tool loads its helpers by their path, so the file itself runs, once its text is checked against what was approved. And a script step gives its outputs through a command channel, never on its standard output ([ADR-0206](0206-a-script-step-records-outputs-through-a-command-channel-with-no-session.md)), while a tool prints one JSON object there, so that it can be tried in any terminal and needs nothing of Verdikt.

**Reading the tools costs one pass a folder.** A list compares the size and the time of the files with the last one and reads again only what changed; the trust of a whole folder is one read of the database. Who last changed a tool takes one git call, made for the page of one tool and never for the list.

The cost: Verdikt cannot tell what a tool loads from outside its folder, such as a library of the machine or a file of the repo, so a change there asks nothing. And a tool that does not declare what it does, does not ask.

Rejected: a manifest beside each script, a second file that drifts from the first; tools kept in the database or in Settings, which no review sees and no colleague gets; an MCP server for each tool, which is a program to keep running for what one script does; and following the imports of each language to know which helpers a tool really loads, which no parser gets right for five languages.

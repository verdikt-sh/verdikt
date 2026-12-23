---
status: accepted
---

# 0249 — The main branch of a repo is found without origin/HEAD

[ADR-0190](0190-project-flows-and-skills-are-read-at-the-base-ref.md) reads project flows and skills at `origin/HEAD`, and falls back to the working tree without it. Git writes that ref on `git clone` only: a repo made with `git init` then `git remote add`, or fetched by another tool, never gets it, and Verdikt showed the working tree as if there were no main branch.

**Without `origin/HEAD`, the base ref is `origin/main`, then `origin/master`.** Any other branch is not guessed, not even the only one of the remote: a task branch pushed first would become the base of every worktree. A repo with none of them still reads its working tree.

**The catalog watches for the ref to appear.** While a repo has no base ref, the flow catalog watches the folder of its remote refs, so a `git fetch` that brings the main branch rereads the list of an open page.

This amends ADR-0190 in the last sentence of "The base ref is the source of truth for project files". ADR-0190 stays accepted for the rest.

Set aside: running `git remote set-head origin --auto`, which needs the network and writes in the user's repo; asking the user for the branch, a question nearly every repo answers by itself.

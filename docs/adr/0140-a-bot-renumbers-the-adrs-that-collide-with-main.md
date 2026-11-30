---
status: accepted
---

# 0140 — A bot renumbers the ADRs that collide with `main`

Two pull requests opened from the same `main` can each add the next ADR number. Each passes its own CI, since the ruleset on `main` does not require a branch to be up to date before it merges, and the second to land leaves `main` with two ADRs under one number, which `pnpm lint:adr` then refuses for every later pull request.

**The pull request that lands second takes the next free number, without a person.** `node scripts/lint/adr-format.mts --fix <base>` gives each ADR the branch added whose number `<base>` already holds the number above every number on either side, renames the file, fixes its title, and rewrites the `ADR-NNNN` references and the links to the old file name on the lines the branch added, never on lines that came from the base. `.github/workflows/adr-fix.yml` runs it on a pull request's branch, with the script as the base has it, and pushes the result as one `docs(adr)` commit. Two triggers start it: the `adr` job of the CI, which checks the ADRs of the merge of the pull request into its base, failing on a pull request of this repository; and `.github/workflows/adr-recheck.yml`, which, when `main` gains an ADR, dispatches it for each open pull request of this repository that adds an ADR under a number `main` now holds, since nothing reruns those pull requests' CI. A pull request from a fork is left to its author, who runs the same command.

**The push uses a GitHub App's token.** A push made with the workflow's own token starts no workflow, so the pull request would keep a failed `ci-ok` until someone pushes again. The App is installed on this repository alone, with read and write access to its contents, and its id and private key are the `ADR_BOT_APP_ID` and `ADR_BOT_PRIVATE_KEY` secrets. Without them the workflow skips with a notice and the author renumbers by hand.

Rejected: requiring branches to be up to date before they merge, which reruns the whole CI of every open pull request after each merge to catch a collision that touches only ADRs; a personal access token, tied to one person's account and wider than one repository; a merge queue, more machinery than one lint needs; and renumbering on `main` after the merge, which would rewrite a number already cited in merged commits and leave `main` broken in between.

---
status: accepted
---

# 0264 — Oracles search for bugs at night, outside the CI

An ordinary spec proves the cases its author thought of. The bugs that lost data or sent private text after a leave were in the others: two operations that cross, a failure at the wrong moment, a rare order of actions. We want a machine to look for those, for hours, without slowing a pull request.

**An oracle says what must hold, never what the code does.** An oracle is a `*.oracle.spec.ts` file next to what it judges. It lists laws, each with the ADR, glossary, issue or spec it comes from, a small model that predicts the right observations, a driver that plays the same history on the real code, and what it leaves out. A law that only the code supports is not written: a bug in the code would become the rule. It is a question for a maintainer.

**Four ways to look, from the surest to the widest.** Every sequence of chosen actions, the shortest first, so a report can say up to which length everything was played; a failure at each call a service makes to a port; every order of the port calls of operations that overlap; and random histories from a recorded seed, for the texts and lengths no list covers. A sequence whose state was already seen may be skipped only when the state covers the model and all the driver observes, and a second pass, left out when the oracle gives no such state, skips nothing. A mutation check then breaks the code in memory and reports what no test noticed. It takes a part of each changed file in turn, first what no night judged yet, so the nights add up instead of starting over; when the untouched tests are too slow for it, the report says so instead of calling them failed.

**The time goes to the search.** Every oracle gets a short first pass, then longer and longer rounds go to those not finished, more to the services. Calibrations, the planted bugs that prove an oracle still sees something, run only for what changed since they last passed and take a tenth of the night at most; one the clock cut is reported as cut, not failed. A bug already known, or accepted in `oracle-accepted.json` with a reason and an ADR or an issue, does not stop a run: the run leaves out what continues a sequence that meets it, goes on, and its report says so.

**They run at night, not in the CI.** `pnpm oracle:night` runs until an hour or for a duration, within a memory limit, and stops only processes it started. The `unit` project leaves the oracles out, in a project of their own, and so does the typecheck of the pull requests; the night typechecks them and reports the errors. The lint still reads them: a pull request that changes a feature is not held by an oracle, which is repaired afterwards. We accept that a bug only an oracle sees reaches `main` and is found the next morning.

**A bug found becomes an ordinary spec.** The fix starts from a failing unit test, which the CI runs from then on. An oracle changes only when a merged change moved the rule it holds, and names that change; it never loosens to turn green.

Rejected: a published library for this, since the runner is a few hundred lines on top of fast-check and must reach our ports and fakes; a short random pass in the CI, which costs a minute on every push and seldom finds what the night does; and keeping the generated cases in the repo, since the same seed and the same lists rebuild them.

---
status: accepted
---

# 0310 — A machine shared by agents runs only the tests a change reaches

ADR-0261 made the heavy suites of one machine wait for each other and gave the push the unit tests its change reaches. Measured over five days of agents working in parallel worktrees, that was not enough. Waiting suites gave up after 20 minutes while the whole end-to-end suite takes 45 to 77, so they overlapped in 45 of the 101 logs that mention the queue. End-to-end runs that name their specs skipped the queue, up to eight at once, and took three times longer when other heavy runs were active. Most pushes ran every unit test, often because one file was deleted or moved. And every change to a screen, however small, asked for the whole end-to-end suite.

**A suite waits as long as the one before it runs.** It reminds the developer what it waits for, and runs beside it only after three hours behind the same suite, in case that one hangs.

**Two end-to-end runs that name their specs run at once, no more.** They take one of two slots, apart from the queue, so that checking one spec never waits behind a whole suite.

**A unit test run tests two packages at once.** A quarter of the cores' worth of packages, each on half the cores, could start twice as many workers as the machine has cores.

**A deleted or moved source file no longer runs every unit test at the push.** The specs the other changes reach run. Vitest relates no spec to a deleted file, not even one that still imports it, so a push whose only code changes are deletions runs none. The typecheck that comes first catches most of the imports left broken, and the CI runs every unit test. A deleted migration, config, manifest or shared test setup still runs them all.

**A change runs the end-to-end specs it reaches, and the whole suite only ends a large one.** End-to-end specs drive the built app, so their imports do not tell what they test: `scripts/dev/e2e-reach.mts` maps folders of code to specs, and `pnpm test:e2e:changed` reads it. A shared or unlisted file adds the core journeys, and a test refuses a spec the table forgets. The whole of `pnpm test:e2e:all` runs once, at the very end of a change that touches several modules or what every screen stands on.

The price is a regression in a screen the table does not link to the change and the core does not visit: it shows at the next whole run, at the latest when a release is verified.

This replaces, in ADR-0261's "The push hook runs the unit tests the change reaches", that a source file deleted or moved runs every unit test; and in its "The heavy suites of one machine wait for each other", the 20 minutes and that naming an end-to-end spec waits for nothing. The rest of ADR-0261 stays accepted.

Rejected: Playwright's `--only-changed`, which follows the imports of the specs and so misses the code of the app; the whole suite on every pull request, for want of macOS runners; and one single slot for named end-to-end runs, which would make a two-minute check wait behind another agent's loop.

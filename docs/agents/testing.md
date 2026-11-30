# Tests and checks

The CI is the truth. The git hooks run a fast subset of it, and every command the CI runs also runs on your machine, the same way. Nothing needs installing beyond `pnpm install`: it installs the hooks.

| Level      | When        | What runs                                                                                                       |
| ---------- | ----------- | --------------------------------------------------------------------------------------------------------------- |
| pre-commit | each commit | oxfmt, oxlint and `pnpm lint:personal-info` on the staged files, and `pnpm lint:knip` when one is a source file |
| pre-push   | each push   | `pnpm check`: the whole lint, the typecheck and the unit tests, cached by turbo; no Docker, no e2e              |
| CI on a PR | each push   | what `pnpm check:ci` runs, plus the end-to-end core; performance and size reported, never blocking              |
| CI on main | each push   | the same, and the performance and size figures recorded in a history                                            |

## Commands

| Command                     | What it runs                                                                                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                | what the push hook runs: `pnpm lint`, `pnpm typecheck` and `pnpm test`                                                                                                    |
| `pnpm check:ci`             | what the CI runs, on your machine: `pnpm check`, `pnpm test:integration`, `pnpm test:compose`, then the build                                                             |
| `pnpm test`                 | the unit tests of every package, with Node alone; turbo goes on past a red package and lists every failure                                                                |
| `pnpm test:one <file>...`   | the spec files named, each with its own package's runner, console output shown; from a package folder, `pnpm -w test:one <file>`; flags such as `-t <title>` pass through |
| `pnpm test:watch <file>...` | the same, rerun on each change, for the specs of one package; `pnpm --filter <package> test:watch` watches all its unit tests                                             |
| `pnpm coverage`             | the unit tests with V8 coverage: a summary per package and an HTML report in its `coverage/`; measured, never a gate                                                      |
| `pnpm test:integration`     | the tests that start a container through Docker (Postgres, `oasdiff` for the OpenAPI guard) or a whole host process; one package at a time                                |
| `pnpm test:compose`         | builds the server's image and starts the root `docker-compose.yml` under a project name of its own                                                                        |
| `pnpm test:e2e`             | the core of the end-to-end suite, on the built apps: about twenty desktop journeys and the web specs; turbo builds what changed first                                     |
| `pnpm test:e2e:all`         | every end-to-end behaviour spec; `pnpm test:e2e:all --filter=desktop -- e2e/<name>.spec.ts` runs one file                                                                 |
| `pnpm perf`                 | the time budgets, apart from every gate: the host's boot, the built server's boot on Postgres (needs Docker), the timed specs of each package and the e2e budgets         |
| `pnpm lint:touched`         | formats and lints the files you staged, changed or created, and runs knip, as the pre-commit hook will                                                                    |

## Unit or integration

A spec that needs nothing but Node is a unit test, and runs in `pnpm test`. A spec that starts a container, or forks a whole host process (`packages/host`'s `main.spec.ts`, `process-lifecycle.spec.ts` and `pty-process.spec.ts`, each booting the host's module graph through tsx), is an integration test: the package's `vitest.config.ts` lists it under `integration` in `testSuites()` (`scripts/test-env/vitest-options.mts`), which keeps it out of the `unit` project that `pnpm test` runs. Today that is those three host specs, `apps/server/test/*.e2e.spec.ts`, three Postgres specs of `apps/server/src` and three of `packages/core`, and the OpenAPI compatibility guard of `packages/server-contract`. `packages/core` also runs its repository specs on Postgres there, with `VERDIKT_TEST_DATABASE=postgres` (ADR-0017). Any Docker runtime works; `scripts/test-env/isolated-env.mts` finds its socket. It also drops `TESTCONTAINERS_RYUK_DISABLED`: Ryuk, the reaper of Testcontainers, removes the containers of a run that was killed. `pnpm test:compose` names its compose project and its image after the run, and removes both at the end, red or green.

## Time budgets

A test whose verdict depends on how loaded the machine is never gates a commit, a push or a pull request (ADR-0115). It lives in `pnpm perf`: a spec named `*.perf.spec.ts`, listed under `perf` in `testSuites()`, or a script a package runs as its `perf`. A behaviour spec asserts no upper bound of wall time: when it must prove that something does not wait, it gives that wait a limit longer than the test's own timeout, or checks a state that only an early answer leaves. A lower bound, such as "waits at least the grace period", stays, since load only makes it hold more surely. A wait for a state, such as a `findBy` or a `waitFor` of Testing Library, a `vi.waitFor` or an `expect.poll`, has no limit of its own shorter than the test's timeout: `apps/web/vitest.setup.ts` sets Testing Library's longer, and `scripts/test-env/` sets Vitest's longer in every package, so the test's timeout is the one guard against a hang and a spec passes no limit of its own to such a wait. `apps/web/vitest.setup.ts` also dismisses every toast before it unmounts the page, without waiting for the toast to finish leaving: sonner keeps its toasts in a store of its module and hands the ones still open to the next `Toaster` that mounts, so a toast a test left open would show in the next test of the file, and a timer of a toast that fires once its `Toaster` is gone does nothing. A test that needs time to pass, such as rounds of a ping, drives it with fake timers rather than waiting for it.

The end-to-end budgets follow the same rule: a desktop spec named `*-budget.spec.ts` or a test tagged `TIMING_TAG` (`apps/desktop/e2e/launch-app.ts`) runs in the `perf-budgets` and `perf-timing` Playwright projects, and the web's `perf.spec.ts` in its `perf` project, never in `core` or `behaviour`. A budget that times short bursts of main thread work between idle pauses, such as the keystrokes of `command-menu-budget.spec.ts`, measures inside `withCoresAwake` (`apps/desktop/e2e/awake-cores.ts`), which keeps one core busy: on an idle Apple Silicon Mac such a burst runs on a core that is still slow from idling and reads about 2.5 times longer than on a busy one, so without it the verdict depends on the power state of the cores rather than on the code.

## Concurrency

`pnpm test`, and so `pnpm check` and the push hook, tests a quarter of the cores' worth of packages at once (`--concurrency=25%`), and each package's Vitest runs on half the cores (`isolatedVitest()`), so that a push shares a loaded machine instead of oversubscribing it. A run that knows its machine, such as the CI's, sets the workers with `VERDIKT_TEST_MAX_WORKERS` (a number or a share such as `100%`), and calls `turbo run test` with a concurrency of its own.

## End-to-end runs

`apps/desktop/playwright.config.ts` names the core journeys in its `core` project; a spec joins it when it covers a journey a release cannot ship without. A failed test is retried twice in the CI and reported as flaky, never on your machine. Each run writes to a folder of its own under `test-results/`, and a failed desktop test carries a screenshot of the window, `main.log`, `host.log` and, when it started one, the server's output. `scripts/dev/playwright-test.mts` refuses to run on a build older than its sources, so a run never tests yesterday's code; through turbo, the build comes first and the check is skipped.

A desktop spec that needs tasks, sessions or archives starts the app on them with the `seed` option of `withApp` (`apps/desktop/e2e/launch-app.ts`): before the launch it copies a database the real migrations made once per worker and writes the rows into it (`apps/desktop/e2e/seed-tasks.ts`), so the app reads them through its real services, and 5000 tasks cost a file copy and one transaction. `mockupTasks(count)` (`apps/desktop/e2e/mockup-tasks.ts`) gives the tasks of the mockup. A seeded task has a ready worktree on an empty folder and its sessions are off, as after a relaunch, so it reads paused; a session that works is a real one, played by the fake agent (`startHookedSession` in `apps/desktop/e2e/session-status-screen.ts`).

A desktop spec copies to and pastes from the real clipboard of the Mac, which is the developer's. The run keeps it and puts it back, so a spec does nothing about it: the global setup (`apps/desktop/e2e/warm-up.ts`) keeps every item and type the clipboard held before the first test, and the global teardown (`no-leftovers.ts`) puts them back after the last, through `holdMachineClipboard` and `releaseMachineClipboard` of `apps/desktop/e2e/machine-clipboard.ts`. Runs of several worktrees share one claim in `/tmp`: the first to start keeps the clipboard and the last to end puts it back, and a run that died holds nothing. A spec reads the clipboard after its own copy, never what an earlier test left in it.

A behaviour test that fails because the machine is loaded is repaired, by waiting on a state instead of a delay, or removed: it is never kept as it is (ADR-0115).

## The CI

`.github/workflows/ci.yml` runs on each push to a pull request and to `main`, the same commands as on your machine (ADR-0115, ADR-0116):

| Job                  | Runner | What runs                                                                                                                                        |
| -------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| lint and typecheck   | macOS  | `pnpm lint`, `pnpm typecheck`                                                                                                                    |
| ADR numbers          | Linux  | `pnpm lint:adr`'s script alone; when it fails on a pull request of this repository, `adr-fix.yml` renumbers the colliding ADRs (ADR-0140)        |
| unit tests           | macOS  | `pnpm test`, with `VERDIKT_TEST_MAX_WORKERS=100%`                                                                                                |
| integration tests    | Linux  | `pnpm test:integration`, `pnpm test:compose`, then the built server's boot budget, which never blocks and keeps its figure as an artifact        |
| end-to-end core      | macOS  | `pnpm test:e2e` against a Homebrew Postgres; a failed test is retried twice, and the results of a failed run are kept as an artifact for 14 days |
| performance and size | macOS  | `pnpm perf` without the server, and size-limit on the web app's initial bundle; never blocks; keeps the figures as artifacts                     |
| performance report   | Linux  | `scripts/perf/report.mts` merges the figures and compares them with `main`'s last; on `main`, they join the history on `gh-pages` (ADR-0141)     |
| ci-ok                | Linux  | passes when every blocking job passed: the one check a pull request must pass                                                                    |

`.github/workflows/perf-comment.yml` posts the report on the pull request, as one comment each push updates.

Every time budget records the figure it compares with its budget through `recordPerfFigure` (`scripts/test-env/perf-figures.mts`), before its assertion, so a figure over budget is kept too. The figure's name says which statistic it is, such as `(p99)`, `(median of 5)` or `(one run)`. The helper writes only when `VERDIKT_PERF_FIGURES` names a folder, one JSON line per figure in a file of its process, so parallel workers never write to the same file; unset, as on your machine, it does nothing. A package whose specs may import only a closed list, such as `@repo/logging`, adds `scripts/test-env/perf-figures.mts` to the list of its spec override in its `.oxlintrc.json`, since a budget spec needs that one import from outside the package. The report shows each figure next to `main`'s last and its budget, and marks it worse when it grew beyond noise: more than 1 % for a size, which is deterministic, and more than 20 % for a time or any other figure of a shared runner. Nothing in it blocks. `.github/perf/index.html` is the page of the history: the record job copies it to `perf/index.html` on `gh-pages` each time, since the benchmark action writes its own page only when none is there. `pr-title.yml` checks that a pull request's title follows the commit format (`scripts/lint/commit-message.mts`), since the squash commit takes it. `adr-recheck.yml` starts `adr-fix.yml` for each open pull request that adds an ADR under a number `main` just took. `pr-policy.yml` closes a pull request from outside the project that does not close an `accepted` issue, and `triage.yml` acts on the `needs-repro`, `wontfix` and `duplicate` labels and on `/assign`.

The macOS runners have no Docker. The end-to-end specs against a real server reach Postgres through `VERDIKT_E2E_POSTGRES_URL` when it is set, and create their databases on that server; unset, they start Postgres through Testcontainers, as on your machine. The tests that need Docker run on the Linux runner.

Every job runs only once the repository is public, or when started by hand from the Actions tab: making the repository public is the one change that turns the CI on. The CI needs, in the repository's settings:

- the secret `VERDIKT_PERSONAL_INFO`, the comma-separated list `pnpm lint:personal-info` checks; in the CI it skips the runner's own identity and checks that list alone;
- a `gh-pages` branch, for the history of the figures;
- a GitHub App installed on the repository alone, with read and write access to its contents, and the secrets `ADR_BOT_APP_ID` and `ADR_BOT_PRIVATE_KEY` holding its id and private key, for the pushes of `adr-fix.yml`; without them, that workflow skips with a notice;
- a ruleset on `main` that requires the `ci-ok` and `pr-title` checks.

Actions are pinned to a commit, with their version in a comment; each job asks for the least the token can do, and a newer run of the same pull request cancels the one before.

## Unit specs of the web app

The web app's specs run in jsdom. `apps/web/src/__tests__/jsdom-stubs.ts` holds the stubs of the browser APIs jsdom lacks, such as `NoResizeObserver`; a spec imports them rather than declaring its own. A spec that drives the page as a user would uses `@testing-library/user-event`, which types and clicks through the same events a browser fires.

A spec that mocks the host, `~/lib/host`, builds the mock with `fakeHost` of `apps/web/src/__tests__/fake-host.ts`, imported inside the factory of `vi.mock` since that factory runs before the spec's imports: `vi.mock("~/lib/host", async () => (await import("~/__tests__/fake-host")).fakeHost({ comment: { countOpen: host.countOpen } }))`, with its spies made by `vi.hoisted`. It takes only the procedures the spec drives, typed on the host's contract, so a procedure renamed or an answer of the wrong shape fails the typecheck; every procedure it is not given answers a promise that never settles, so a hook that starts reading or invalidating one more query leaves its query pending instead of breaking specs that never look at it. Its second argument replaces the other exports of the module, which default to a connected desktop host on macOS. A spec that hand-builds the client with `createTanstackQueryUtils(client as never)` moves to `fakeHost` the day it breaks or is rewritten.

Code split out of the first bundle loads into a store of `apps/web/src/lib/loaded-code.ts` and shows the moment it arrives (ADR-0127). A spec that renders such a part before its code is in, such as one that calls `vi.resetModules()`, awaits the store's `load()` first, as the terminal specs do. A spec that proves a part shows without the wait React puts on revealing suspended content renders it, awaits the import of the part's module, then calls `settleWithoutAct()` of `apps/web/src/__tests__/settle-without-act.ts`: it lets the event loop turn outside `act()`, which skips that wait, and passes no wall time a test could depend on. A spec that checks what shows while the code is not in, such as `quit-confirm-slow-dialog.spec.tsx`, makes the mocked module wait.

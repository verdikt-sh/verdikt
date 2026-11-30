---
status: accepted
---

# 0115 — The CI is the truth, and the hooks run a fast subset of it

A contributor must get the same verdict on their machine as in the CI, without installing anything beyond `pnpm install` or changing their own setup, and a push must not wait three quarters of an hour on a gate that a loaded machine turns red.

**Four levels, the same commands at each.** The pre-commit hook formats, lints and checks for personal information on the staged files alone, and runs knip on the whole repo when a source file is staged, in a few seconds. The pre-push hook runs `pnpm check`: the whole lint, the typecheck and the unit tests, cached by turbo, with no Docker and no end-to-end test, in a few minutes. The CI runs on each push to a pull request and blocks it: the same check, then the tests that need Docker, the core of the end-to-end suite and the size budget. On `main` it runs the same, and records the performance figures. `pnpm check:ci` runs on a contributor's machine what the CI runs. The hooks are installed by husky from `prepare`, so they need no agent tool and no global install.

**Unit tests need nothing but Node.** A test that starts a container goes to the integration suite, which the CI runs and a contributor runs when they touch the server or the database. A test whose verdict depends on how loaded the machine is does not gate anything: a time budget is measured and recorded, never a reason to refuse a push, and a behaviour test that fails under load is repaired or removed, never kept as it is. The pre-push hook bounds its own concurrency by the cores of the machine, a quarter of them in packages at once and half of them in workers within each, so that a push shares a machine already busy instead of oversubscribing it; the CI sets its own.

**Retries only in the CI.** The CI retries a failed end-to-end test twice and reports it as flaky; a local run never retries, so a flake shows up where it is written.

**The CI runs on macOS.** The end-to-end tests drive the desktop app with the keys and folders of macOS, and the standard macOS runners cost nothing for a public repository. The tests that need Docker run on Linux, which the macOS runners lack (ADR-0116); the rest of Linux comes with the app's own Linux support.

Rejected: running every end-to-end test before each push, which took 45 minutes and failed on load; a pre-push hook without the unit tests, which let a red test reach the CI; and an agent tool to install the hooks, which a contributor without that tool would not have.

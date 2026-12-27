import assert from "node:assert/strict";
import { test } from "node:test";

import { changesIn, testPlan } from "./test-pushed.mts";

function changed(...paths: string[]) {
  return paths.map((path) => ({ status: "M", path }));
}

const SERVICE = "packages/core/src/modules/task/task.service.ts";

test("a change to code alone runs the tests that import it", () => {
  assert.deepEqual(
    testPlan(
      changed(
        SERVICE,
        "packages/core/src/modules/task/task.service.spec.ts",
        "packages/core/src/test-utils/engines.ts",
        "apps/web/src/features/board/components/board.tsx",
        "apps/web/src/__tests__/fake-host.ts",
        "docs/roadmap.md",
      ),
    ),
    { run: "related" },
  );
});

test("a change whose reach cannot be told runs every unit test", () => {
  for (const path of [
    "pnpm-lock.yaml",
    "package.json",
    "turbo.json",
    "packages/core/package.json",
    "packages/core/vitest.config.ts",
    "packages/db/drizzle/0001_first.sql",
    "apps/web/vitest.setup.ts",
    "packages/host/test/vitest.global-setup.ts",
    "scripts/test-env/vitest-setup.mts",
    ".claude/skills/report-verdikt-issue/SKILL.md",
    ".github/ISSUE_TEMPLATE/bug.yml",
    "a-file-nobody-has-thought-of",
  ]) {
    assert.deepEqual(
      testPlan(changed(SERVICE, path)),
      { run: "all", because: `${path} was changed` },
      path,
    );
  }
});

test("a deleted or moved code file leaves the tests related to the other changes", () => {
  for (const path of [
    SERVICE,
    "packages/core/src/modules/task/task.service.spec.ts",
    "packages/host/test/terminal.spec.ts",
  ]) {
    assert.deepEqual(
      testPlan([
        { status: "D", path },
        { status: "A", path: "packages/core/src/modules/task/moved.ts" },
      ]),
      { run: "related" },
      path,
    );
  }
});

test("a deleted file whose reach cannot be told runs every unit test", () => {
  for (const path of [
    "pnpm-lock.yaml",
    "packages/core/package.json",
    "packages/core/vitest.config.ts",
    "packages/db/drizzle/0001_first.sql",
    "packages/host/test/vitest.global-setup.ts",
    "a-file-nobody-has-thought-of",
  ]) {
    assert.deepEqual(
      testPlan([...changed(SERVICE), { status: "D", path }]),
      { run: "all", because: `${path} was deleted` },
      path,
    );
  }
});

test("deletions of code alone run none, since no test can be related to them", () => {
  assert.deepEqual(
    testPlan([{ status: "D", path: SERVICE }, ...changed("docs/roadmap.md")]),
    { run: "none", because: "the code changes are only deletions" },
  );
});

test("a change no unit test reads runs none", () => {
  const none = { run: "none", because: "nothing a unit test reads changed" };
  assert.deepEqual(testPlan([]), none);
  assert.deepEqual(
    testPlan([
      ...changed("docs/roadmap.md", "oxlint-plugins/back/layout/index.js"),
      { status: "D", path: "docs/old.md" },
    ]),
    none,
  );
});

test("git's list of changes is read as pairs of a status and a path", () => {
  assert.deepEqual(changesIn(["M", "a b.ts", "D", "c.ts"]), [
    { status: "M", path: "a b.ts" },
    { status: "D", path: "c.ts" },
  ]);
});

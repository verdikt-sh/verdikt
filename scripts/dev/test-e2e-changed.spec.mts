import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

import {
  LISTS,
  SHARED,
  SHARED_UNLESS_LISTED,
  UNREACHED,
} from "./e2e-reach-rules.mts";
import { CORE, REACHES, TIMED_ONLY, WHOLE_SUITE_ONLY } from "./e2e-reach.mts";
import {
  behaviourSpecs,
  describe,
  hasWord,
  namedSpecs,
  planFor,
  readE2eFiles,
  runsOf,
  specsImporting,
  specsNamed,
} from "./test-e2e-changed.mts";

const ROOT = resolve(import.meta.dirname, "../..");
const FILES = readE2eFiles();
const SPECS = behaviourSpecs(FILES);
const ON_DISK = execFileSync("git", ["-C", ROOT, "ls-files", "-z"], {
  encoding: "utf8",
}).split("\0");
const TABLE_FILE = "scripts/dev/e2e-reach-*.mts";

function desktop(name: string): string {
  return `apps/desktop/e2e/${name}.spec.ts`;
}

function plan(...changed: string[]) {
  return planFor(changed, FILES);
}

test("every behaviour spec is selected by an area, or listed as run by the whole suite only", () => {
  const selected = new Set(
    REACHES.flatMap(({ specs }) =>
      specs.flatMap((pattern) => specsNamed(pattern, SPECS)),
    ),
  );
  const forgotten = SPECS.filter(
    (spec) =>
      !selected.has(spec) &&
      !Object.keys(WHOLE_SUITE_ONLY).some((name) => desktop(name) === spec),
  );
  assert.deepEqual(
    forgotten,
    [],
    `add these specs to the areas they test in ${TABLE_FILE}`,
  );
});

test("every path, word, spec and rule of the table matches something on disk", () => {
  const stale = [
    ...REACHES.flatMap(({ area, paths, words, specs }) => [
      ...paths
        .filter((path) => !ON_DISK.some((file) => file.startsWith(path)))
        .map((path) => `${area}: path ${path}`),
      ...words
        .filter((word) => !ON_DISK.some((file) => hasWord(file, word)))
        .map((word) => `${area}: word ${word}`),
      ...specs
        .filter((pattern) => specsNamed(pattern, SPECS).length === 0)
        .map((pattern) => `${area}: spec ${pattern}`),
    ]),
    ...[...SHARED, ...SHARED_UNLESS_LISTED, ...UNREACHED].flatMap(
      ({ why, paths }) =>
        paths
          .filter((path) => !ON_DISK.some((file) => path.test(file)))
          .map((path) => `${why}: ${path.source}`),
    ),
    ...TIMED_ONLY.filter(
      (name) => !(FILES.get(desktop(name)) ?? "").includes("TIMING_TAG"),
    ).map((name) => `timed spec ${name}`),
    ...LISTS.filter((path) => !ON_DISK.some((file) => path.test(file))).map(
      (path) => `lists: ${path.source}`,
    ),
    ...[...Object.keys(WHOLE_SUITE_ONLY), ...CORE]
      .filter((name) => !SPECS.includes(desktop(name)))
      .map((name) => `spec ${name}`),
  ];
  assert.deepEqual(stale, [], `remove or rename these in ${TABLE_FILE}`);
});

test("the core of the table is the core project of the desktop's Playwright config", () => {
  const config = readFileSync(
    join(ROOT, "apps/desktop/playwright.config.ts"),
    "utf8",
  );
  const list = /const CORE_SPECS = \[([^\]]*)\]/u.exec(config)?.[1] ?? "";
  const names = [...list.matchAll(/"([^"]+)"/gu)].map(([, name]) => name);
  assert.deepEqual(CORE, names);
});

test("a file of one area runs the specs of that area, without the core", () => {
  const changed = plan("packages/core/src/modules/export/export.module.ts");
  assert.deepEqual(changed.core, []);
  assert.deepEqual(namedSpecs(changed), [
    desktop("personal-connect"),
    desktop("solo-export"),
  ]);
  assert.deepEqual(runsOf(changed), [
    {
      command: "pnpm",
      args: [
        "test:e2e:all",
        "--filter=desktop",
        "--",
        "e2e/personal-connect.spec.ts",
        "e2e/solo-export.spec.ts",
      ],
    },
  ]);
});

test("the contract, the table and the hook of one concept select its area", () => {
  for (const file of [
    "packages/sdk/src/comment.contract.ts",
    "packages/db/src/synced/tables/comment.table.ts",
    "packages/host/src/rpc/mappers/comment.mapper.ts",
    "apps/web/src/hooks/use-comment-view.ts",
  ]) {
    const changed = plan(file);
    assert.deepEqual(changed.core, [], file);
    assert.ok(namedSpecs(changed).includes(desktop("comments-menu")), file);
  }
});

test("a shared or unknown file adds the core, and the output names it and says why", () => {
  for (const file of [
    "apps/web/src/components/ui/button.tsx",
    "packages/db/src/sqlite/sqlite.migrations.ts",
    "packages/sdk/src/index.ts",
    "apps/desktop/src/main/main.ts",
    "packages/host/src/host.module.ts",
    "pnpm-lock.yaml",
    "packages/core/src/modules/a-module-nobody-listed/a.service.ts",
  ]) {
    const changed = plan(file);
    assert.deepEqual(
      runsOf(changed).at(-1),
      { command: "pnpm", args: ["test:e2e"] },
      file,
    );
    assert.ok(
      describe(changed).some((line) =>
        line.startsWith(`core journeys: ${file}: `),
      ),
      file,
    );
  }
});

test("a list every feature adds to brings the core only when the change selects no area", () => {
  const list = "packages/db/src/sqlite/sqlite.migrations.ts";
  const alone = plan(list);
  assert.deepEqual(
    alone.core.map(({ file }) => file),
    [list],
  );
  const withItsFeature = plan(
    list,
    "packages/sdk/src/index.ts",
    "packages/core/src/modules/export/export.module.ts",
  );
  assert.deepEqual(withItsFeature.core, []);
  assert.equal(namedSpecs(withItsFeature).length, 2);
  assert.ok(describe(withItsFeature)[0]?.startsWith("2 file(s)"));
});

test("no spec runs twice when the core runs", () => {
  const changed = plan(
    "packages/core/src/modules/archive/archive.module.ts",
    "apps/web/e2e/tooltip.spec.ts",
    "apps/web/src/main.tsx",
  );
  const named = namedSpecs(changed);
  assert.ok(named.includes(desktop("archived")));
  assert.ok(!named.includes(desktop("archive")));
  assert.deepEqual(
    runsOf(changed).map(({ args }) => args[0]),
    ["test:e2e:all", "test:e2e"],
  );
});

test("a changed spec runs itself, with the filter of its app", () => {
  assert.deepEqual(
    runsOf(plan(desktop("members"), "apps/web/e2e/tooltip.spec.ts")).map(
      ({ args }) => args.slice(1),
    ),
    [
      ["--filter=desktop", "--", "e2e/members.spec.ts"],
      ["--filter=web", "--", "e2e/tooltip.spec.ts"],
    ],
  );
});

test("a helper runs the specs that import it, directly or not, and the core when most do", () => {
  const files = new Map([
    ["apps/desktop/e2e/a.spec.ts", 'import { x } from "./screen.js";'],
    ["apps/desktop/e2e/b.spec.ts", ""],
    ["apps/desktop/e2e/screen.ts", 'import { y } from "./deep.js";'],
    ["apps/desktop/e2e/deep.ts", ""],
  ]);
  assert.deepEqual(specsImporting("apps/desktop/e2e/deep.ts", files), [
    "apps/desktop/e2e/a.spec.ts",
  ]);
  assert.equal(plan("apps/desktop/e2e/launch-app.ts").core.length, 1);
  assert.equal(plan("apps/desktop/e2e/warm-up.ts").core.length, 1);
});

test("what no e2e spec reaches runs nothing, and is still told", () => {
  const changed = plan(
    "docs/agents/testing.md",
    "packages/core/src/modules/task/task.service.spec.ts",
    ".github/workflows/ci.yml",
    "oxlint-plugins/back/layout/index.js",
    "scripts/dev/test-one.mts",
    "apps/desktop/e2e/board-budget.spec.ts",
    "apps/web/e2e/perf.spec.ts",
    desktop("session-switch"),
    "apps/desktop/e2e/deleted.spec.ts",
  );
  assert.deepEqual(runsOf(changed), []);
  assert.equal(changed.unreached.length, 9);
  assert.equal(describe(changed).at(-1), "no e2e spec to run");
});

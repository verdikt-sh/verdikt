import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";

import { FIRST_SCREEN, type FirstScreen } from "./first-screen-list.mts";
import { firstScreenProblems, touchesFirstScreen } from "./first-screen.mts";
import { checksFor } from "./lint-staged.config.mts";

const LIST: FirstScreen = {
  packages: { react: "draws the page" },
  ui: { "button.tsx": "the header holds a button" },
};

const LOADED_LATER = [
  "@dagrejs/dagre",
  "@mdit/plugin-alert",
  "@mdit/plugin-tasklist",
  "@orpc/contract",
  "@pierre/highlights",
  "@xterm/xterm",
  "cmdk",
  "dompurify",
  "markdown-it",
  "mermaid",
  "pdfjs-dist",
  "sonner",
  "zod",
];

const BASE = {
  "apps/web/tsconfig.json": JSON.stringify({
    compilerOptions: {
      jsx: "react-jsx",
      module: "esnext",
      moduleResolution: "bundler",
      paths: { "~/*": ["./src/*"] },
    },
  }),
  "apps/web/src/main.tsx":
    'import "react";\nimport "~/app.css";\nimport "~/screen";\n',
  "apps/web/src/screen.tsx": 'import "~/components/ui/button";\n',
  "apps/web/src/components/ui/button.tsx": "export const Button = 1;\n",
  "apps/web/src/components/ui/menu.tsx": "export const Menu = 1;\n",
  "apps/web/src/lib/dates.ts": 'export { format } from "date-kit/format";\n',
  "packages/sdk/package.json": JSON.stringify({
    name: "@repo/sdk",
    exports: { ".": "./src/index.ts", "./task": "./src/task.ts" },
  }),
  "packages/sdk/src/index.ts": 'export * from "./task.js";\nimport "zod";\n',
  "packages/sdk/src/task.ts": "export const task = 1;\n",
};

const SCREEN = "apps/web/src/screen.tsx";
const BUTTON = 'import "~/components/ui/button";\n';

describe("first-screen", () => {
  const workspaces: string[] = [];

  function problemsWith(files: Record<string, string>, list = LIST): string[] {
    const workspace = realpathSync(
      mkdtempSync(join(tmpdir(), "verdikt-first-screen-")),
    );
    workspaces.push(workspace);
    for (const [path, body] of Object.entries({ ...BASE, ...files })) {
      const target = join(workspace, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, body);
    }
    mkdirSync(join(workspace, "node_modules/@repo"), { recursive: true });
    symlinkSync(
      join(workspace, "packages/sdk"),
      join(workspace, "node_modules/@repo/sdk"),
    );
    return firstScreenProblems(
      join(workspace, "apps/web/tsconfig.json"),
      list,
    ).map(({ at, message }) => `${at}: ${message}`);
  }

  const screen = (source: string): string[] =>
    problemsWith({ [SCREEN]: `${BUTTON}${source}` });

  after(() => {
    for (const workspace of workspaces) {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  test("accepts what the list holds, and stylesheets", () => {
    assert.deepEqual(problemsWith({}), []);
  });

  for (const [why, source] of [
    ["code loaded from a function", 'export const f = () => import("cmdk");\n'],
    ["an import type", 'import type { Command } from "cmdk";\n'],
    ["an export type", 'export type { Command } from "cmdk";\n'],
    ["an SDK subpath", 'import { task } from "@repo/sdk/task";\n'],
  ] as const) {
    test(`accepts ${why}`, () => {
      assert.deepEqual(screen(source), []);
    });
  }

  for (const library of LOADED_LATER) {
    test(`the real list refuses ${library}, imported four files deep`, () => {
      const problems = problemsWith(
        {
          [SCREEN]: `${BUTTON}import "~/features/a";\n`,
          "apps/web/src/features/a.ts": 'import "~/features/b";\n',
          "apps/web/src/features/b.ts": 'export * from "~/features/c";\n',
          "apps/web/src/features/c.ts": `import "${library}";\n`,
        },
        FIRST_SCREEN,
      ).filter((problem) => !problem.includes("no longer loads"));

      assert.deepEqual(problems, [
        `apps/web/src/features/c.ts:1: the first screen loads the package ${library}, which is not on its list (apps/web/src/main.tsx > apps/web/src/screen.tsx > apps/web/src/features/a.ts > apps/web/src/features/b.ts > apps/web/src/features/c.ts > ${library})`,
      ]);
    });
  }

  test("names a package by its own name when a subpath of it is imported", () => {
    assert.match(
      screen('import "~/lib/dates";\n').join("\n"),
      /loads the package date-kit, .*dates\.ts > date-kit\/format\)$/u,
    );
  });

  test("refuses a components/ui file off the list", () => {
    assert.deepEqual(screen('import { Menu } from "~/components/ui/menu";\n'), [
      "apps/web/src/screen.tsx:2: the first screen loads apps/web/src/components/ui/menu.tsx, which is not on its list (apps/web/src/main.tsx > apps/web/src/screen.tsx > apps/web/src/components/ui/menu.tsx)",
    ]);
  });

  test("follows a workspace package down to what it imports", () => {
    assert.deepEqual(screen('import { task } from "@repo/sdk";\n'), [
      "packages/sdk/src/index.ts:2: the first screen loads the package zod, which is not on its list (apps/web/src/main.tsx > apps/web/src/screen.tsx > packages/sdk/src/index.ts > zod)",
    ]);
  });

  test("refuses inline type imports alone, which still load the module", () => {
    assert.equal(screen('import { type Command } from "cmdk";\n').length, 1);
  });

  for (const [why, source] of [
    ["an import() outside a function", 'void import("~/lib/dates");\n'],
    [
      "an eager glob",
      'export const all = import.meta.glob("./*.ts", { eager: true });\n',
    ],
  ] as const) {
    test(`refuses ${why}, which runs as the file loads`, () => {
      const [problem = "", ...others] = screen(source);
      assert.match(problem, /^apps\/web\/src\/screen\.tsx:2: .*at once/u);
      assert.deepEqual(others, []);
    });
  }

  test("refuses an entry the first screen no longer loads", () => {
    const problems = problemsWith(
      {},
      {
        packages: { ...LIST.packages, zod: "parses" },
        ui: { ...LIST.ui, "menu.tsx": "opens" },
      },
    );
    assert.equal(problems.length, 2);
    assert.match(problems[0] ?? "", /no longer loads zod; remove it/u);
    assert.match(problems[1] ?? "", /no longer loads components\/ui\/menu/u);
  });

  test("throws on a local import it cannot find rather than skip it", () => {
    assert.throws(() => screen('import "~/lib/gone.queries";\n'), /not found/u);
  });

  test("runs on the files of the web app and of the SDK, not on their specs", () => {
    assert.ok(touchesFirstScreen("apps/web/src/lib/host.ts"));
    assert.ok(touchesFirstScreen("packages/sdk/src/index.ts"));
    assert.ok(!touchesFirstScreen("apps/web/src/lib/host.spec.ts"));
    assert.ok(!touchesFirstScreen("packages/core/src/libs/a.ts"));
  });

  test("lint:touched runs it when such a file changed, and only then", () => {
    const command = "pnpm --loglevel silent lint:first-screen";
    assert.ok(checksFor(["apps/web/src/lib/host.ts"]).includes(command));
    assert.ok(!checksFor(["packages/core/src/libs/a.ts"]).includes(command));
  });
});

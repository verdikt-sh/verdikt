import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  after,
  afterEach,
  before,
  beforeEach,
  describe,
  test,
} from "node:test";

import {
  type Invocation,
  browserExecutable,
  missingBrowsers,
  missingBuild,
  needsSlot,
  newestFile,
  parseInvocation,
  removeOldRuns,
  staleBuild,
} from "./playwright-test.mts";

describe("parseInvocation", () => {
  test("drops the -- pnpm keeps before a script's arguments, which Playwright would otherwise ignore", () => {
    assert.deepEqual(
      parseInvocation(["--", "e2e/deep-link.spec.ts", "-g", "a title"]),
      {
        needs: [],
        browsers: [],
        sources: [],
        args: ["e2e/deep-link.spec.ts", "-g", "a title"],
      },
    );
  });

  test("passes arguments without a leading -- unchanged", () => {
    assert.deepEqual(parseInvocation(["e2e/a.spec.ts", "--", "x"]), {
      needs: [],
      browsers: [],
      sources: [],
      args: ["e2e/a.spec.ts", "--", "x"],
    });
    assert.deepEqual(parseInvocation([]), {
      needs: [],
      browsers: [],
      sources: [],
      args: [],
    });
  });

  test("takes the files the script needs before the caller's arguments", () => {
    assert.deepEqual(
      parseInvocation([
        "--needs",
        "dist/a",
        "--needs-browser",
        "chromium",
        "--needs",
        "dist/b",
        "--built-from",
        "src",
        "--",
        "e2e/a.spec.ts",
      ]),
      {
        needs: ["dist/a", "dist/b"],
        browsers: ["chromium"],
        sources: ["src"],
        args: ["e2e/a.spec.ts"],
      },
    );
  });
});

function runOf(...args: string[]): Invocation {
  return parseInvocation(["--", ...args]);
}

describe("needsSlot", () => {
  test("is true for a run of its own, with or without a spec named", () => {
    assert.equal(needsSlot(runOf("e2e/a.spec.ts"), {}), true);
    assert.equal(needsSlot(runOf(), {}), true);
  });

  test("is false in the CI, inside a suite that holds the queue, and when nothing runs", () => {
    assert.equal(needsSlot(runOf(), { CI: "true" }), false);
    assert.equal(needsSlot(runOf(), { VERDIKT_MACHINE_QUEUE: "held" }), false);
    assert.equal(needsSlot(runOf("--list"), {}), false);
    assert.equal(needsSlot(runOf("--help"), {}), false);
  });
});

describe("missingBuild", () => {
  let appDir = "";

  before(() => {
    appDir = mkdtempSync(join(tmpdir(), "playwright-test-"));
    writeFileSync(
      join(appDir, "package.json"),
      JSON.stringify({ name: "app" }),
    );
    mkdirSync(join(appDir, "dist"));
    writeFileSync(join(appDir, "dist", "built"), "");
  });

  after(() => rmSync(appDir, { recursive: true, force: true }));

  test("names the missing build and the root command that makes it", () => {
    const problem = missingBuild(
      appDir,
      {
        needs: ["dist/built", "dist/absent"],
        browsers: [],
        sources: [],
        args: [],
      },
      {},
    );
    assert.match(problem ?? "", /^app: dist\/absent missing/);
    assert.match(problem ?? "", /pnpm test:e2e:all --filter=app -- <specs>/);
  });

  test("lets a run through when the build is there, when it only lists, or when it tests a packaged app", () => {
    assert.equal(
      missingBuild(
        appDir,
        { needs: ["dist/built"], browsers: [], sources: [], args: [] },
        {},
      ),
      null,
    );
    assert.equal(
      missingBuild(
        appDir,
        { needs: ["dist/absent"], browsers: [], sources: [], args: ["--list"] },
        {},
      ),
      null,
    );
    assert.equal(
      missingBuild(
        appDir,
        { needs: ["dist/absent"], browsers: [], sources: [], args: [] },
        { VERDIKT_E2E_EXECUTABLE: "/Applications/Verdikt Test.app" },
      ),
      null,
    );
  });

  test("names a browser Playwright has not installed and the pnpm command that installs it", () => {
    const problem = missingBrowsers(
      appDir,
      { needs: [], browsers: ["chromium"], sources: [], args: [] },
      () => join(appDir, "no-browser-here"),
    );
    assert.match(problem ?? "", /^app: Playwright's chromium is not installed/);
    assert.match(
      problem ?? "",
      /pnpm --filter app exec playwright install chromium/,
    );
  });

  test("lets a run through when the browser is there or when it only lists", () => {
    const installed = join(appDir, "dist", "built");
    assert.equal(
      missingBrowsers(
        appDir,
        { needs: [], browsers: ["chromium"], sources: [], args: [] },
        () => installed,
      ),
      null,
    );
    assert.equal(
      missingBrowsers(
        appDir,
        { needs: [], browsers: ["chromium"], sources: [], args: ["--list"] },
        () => "",
      ),
      null,
    );
  });
});

describe("staleBuild", () => {
  let appDir = "";
  const BUILT_AT = new Date("2026-01-02T00:00:00Z");
  const BEFORE = new Date("2026-01-01T00:00:00Z");
  const AFTER = new Date("2026-01-03T00:00:00Z");

  function touch(path: string, at: Date): void {
    writeFileSync(join(appDir, path), "");
    utimesSync(join(appDir, path), at, at);
  }

  before(() => {
    appDir = mkdtempSync(join(tmpdir(), "playwright-stale-"));
    writeFileSync(
      join(appDir, "package.json"),
      JSON.stringify({ name: "app" }),
    );
    mkdirSync(join(appDir, "dist"));
    mkdirSync(join(appDir, "src", "deep"), { recursive: true });
    mkdirSync(join(appDir, "src", "node_modules"));
    touch("dist/built", BUILT_AT);
    touch("src/old.ts", BEFORE);
    touch("src/node_modules/ignored.js", AFTER);
  });

  after(() => rmSync(appDir, { recursive: true, force: true }));

  const invocation = {
    needs: ["dist/built"],
    browsers: [],
    sources: ["src"],
    args: [],
  };

  test("lets a run through when no source changed after the build, whatever node_modules holds", () => {
    assert.equal(staleBuild(appDir, invocation, {}), null);
  });

  test("names the source that changed after the build and the root command that rebuilds it, unless turbo built it first", () => {
    touch("src/deep/new.ts", AFTER);
    const problem = staleBuild(appDir, invocation, {});
    assert.match(
      problem ?? "",
      /^app: .*src\/deep\/new\.ts changed after the build/,
    );
    assert.match(problem ?? "", /pnpm test:e2e:all --filter=app -- <specs>/);
    assert.equal(
      staleBuild(appDir, { ...invocation, args: ["--list"] }, {}),
      null,
    );
    assert.equal(
      staleBuild(appDir, invocation, {
        VERDIKT_E2E_EXECUTABLE: "/Applications/Verdikt Test.app",
      }),
      null,
    );
    assert.equal(staleBuild(appDir, invocation, { TURBO_HASH: "abc" }), null);
  });

  test("finds the newest file under a folder, and nothing in a folder that is not there", () => {
    assert.equal(newestFile(join(appDir, "absent")), null);
    assert.match(newestFile(join(appDir, "src"))?.path ?? "", /new\.ts$/);
  });
});

function invocationOf(args: string[] = []) {
  return { needs: [], browsers: [], sources: [], args };
}

describe("removeOldRuns", () => {
  const OLDEST = "2026-01-01T10-00-00.000Z";
  const MIDDLE = "2026-01-02T09-00-00.000Z";
  const NEWEST = "2026-01-02T10-00-00.000Z";
  let appDir = "";

  beforeEach(() => {
    appDir = mkdtempSync(join(tmpdir(), "playwright-runs-"));
    for (const run of [MIDDLE, NEWEST, OLDEST]) {
      mkdirSync(join(appDir, "test-results", run, "a-test"), {
        recursive: true,
      });
    }
  });

  afterEach(() => rmSync(appDir, { recursive: true, force: true }));

  function left(): string[] {
    return readdirSync(join(appDir, "test-results")).toSorted();
  }

  test("removes the oldest runs and keeps the newest ones", () => {
    removeOldRuns(appDir, invocationOf(), 2);
    assert.deepEqual(left(), [MIDDLE, NEWEST]);
  });

  test("leaves alone what is not the folder of a run", () => {
    mkdirSync(join(appDir, "test-results", "kept-by-hand"));
    writeFileSync(join(appDir, "test-results", "probe.mts"), "");
    removeOldRuns(appDir, invocationOf(), 0);
    assert.deepEqual(left(), ["kept-by-hand", "probe.mts"]);
  });

  test("removes nothing when it only lists the tests, nor when no run was made yet", () => {
    removeOldRuns(appDir, invocationOf(["--list"]), 0);
    assert.deepEqual(left(), [OLDEST, MIDDLE, NEWEST]);
    rmSync(join(appDir, "test-results"), { recursive: true });
    assert.doesNotThrow(() => removeOldRuns(appDir, invocationOf(), 0));
  });
});

describe("browserExecutable", () => {
  test("reads the path from @playwright/test, whose export is its test function", () => {
    const testFunction = Object.assign(() => undefined, {
      chromium: { executablePath: () => "/browsers/chromium" },
    });
    assert.equal(
      browserExecutable(testFunction, "chromium"),
      "/browsers/chromium",
    );
    assert.equal(browserExecutable(null, "chromium"), "");
  });
});

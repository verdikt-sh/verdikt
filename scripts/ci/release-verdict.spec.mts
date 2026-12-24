import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { releaseProblem } from "./release-verdict.mts";

const BRANCH = "release-please--branches--main--components--verdikt";

type CheckInput = {
  name?: string;
  status?: string;
  conclusion?: string | null;
  at?: number;
  app?: string;
};

function check({
  name = "release-ok",
  status = "completed",
  conclusion = "success",
  at = 1,
  app = "github-actions",
}: CheckInput = {}): object {
  return {
    name,
    status,
    conclusion,
    started_at: `2026-12-24T10:0${at}:00Z`,
    app: { slug: app },
  };
}

const TABLE: {
  title: string;
  behindBy?: number | null;
  checkRuns: object[];
  says: RegExp | null;
}[] = [
  { title: "a verified commit", checkRuns: [check()], says: null },
  {
    title: "a commit nobody verified",
    checkRuns: [],
    says: /has not been verified.*gh workflow run verify-release\.yml --ref release-please--/u,
  },
  {
    title: "a failed verification",
    checkRuns: [check({ conclusion: "failure" })],
    says: /ended on this commit with "failure"/u,
  },
  {
    title: "a cancelled verification",
    checkRuns: [check({ conclusion: "cancelled" })],
    says: /with "cancelled"/u,
  },
  {
    title: "a skipped verification",
    checkRuns: [check({ conclusion: "skipped" })],
    says: /with "skipped"/u,
  },
  {
    title: "a verification still running",
    checkRuns: [check({ status: "in_progress", conclusion: null })],
    says: /is about to end/u,
  },
  {
    title: "a failure after a pass, whatever the order listed",
    checkRuns: [check({ at: 2, conclusion: "failure" }), check({ at: 1 })],
    says: /with "failure"/u,
  },
  {
    title: "a pass after a failure, whatever the order listed",
    checkRuns: [check({ at: 2 }), check({ at: 1, conclusion: "failure" })],
    says: null,
  },
  {
    title: "a verified commit that main has moved past",
    behindBy: 2,
    checkRuns: [check()],
    says: /2 commit\(s\) behind main/u,
  },
  {
    title: "a commit GitHub cannot compare with main",
    behindBy: null,
    checkRuns: [check()],
    says: /did not say/u,
  },
  {
    title: "a check of the same name from another app",
    checkRuns: [check({ app: "someone-else" })],
    says: /has not been verified/u,
  },
  {
    title: "another check that passed",
    checkRuns: [check({ name: "suites / ci-ok" })],
    says: /has not been verified/u,
  },
];

for (const { title, behindBy = 0, checkRuns, says } of TABLE) {
  test(`${title} ${says === null ? "may be released" : "is refused"}`, () => {
    const problem = releaseProblem({ branch: BRANCH, behindBy, checkRuns });

    if (says === null) assert.equal(problem, null);
    else assert.match(problem ?? "", says);
  });
}

function play(checkRuns: object[]): { status: number | null; stdout: string } {
  const folder = mkdtempSync(join(tmpdir(), "release-verdict-"));
  try {
    writeFileSync(
      join(folder, "gh"),
      `#!/bin/sh\ncase "$2" in\n*/compare/main...abc*) echo '{"behind_by":0}' ;;\n*/commits/abc/check-runs*) echo '${JSON.stringify({ check_runs: checkRuns })}' ;;\n*) exit 1 ;;\nesac\n`,
      { mode: 0o755 },
    );
    const script = fileURLToPath(
      new URL("release-verdict.mts", import.meta.url),
    );
    return spawnSync(process.execPath, [script], {
      encoding: "utf8",
      env: {
        PATH: [folder, process.env.PATH].join(delimiter),
        SHA: "abc",
        BRANCH,
        GITHUB_REPOSITORY: "acme/app",
      },
    });
  } finally {
    rmSync(folder, { recursive: true });
  }
}

test("the command asks GitHub about the commit and answers with its exit code", () => {
  assert.equal(play([check()]).status, 0);

  const refused = play([]);
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /^::error title=The release is not verified::/u);
});

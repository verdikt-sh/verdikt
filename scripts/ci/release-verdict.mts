import { execFileSync } from "node:child_process";

import {
  isJsonObject,
  type JsonObject,
  objectField,
  parseJsonObject,
  stringField,
} from "../lib/json.mts";

const NAME = "release-verdict";
export const RELEASE_CHECK = "release-ok";
const ACTIONS_APP = "github-actions";
const BASE = "main";

export type ReleaseHead = {
  branch: string;
  behindBy: number | null;
  checkRuns: readonly unknown[];
};

function startOf(run: JsonObject): string {
  return stringField(run, "started_at") ?? "";
}

function newestCheck(checkRuns: readonly unknown[]): JsonObject | null {
  const runs = checkRuns
    .filter(isJsonObject)
    .filter(
      (run) =>
        stringField(run, "name") === RELEASE_CHECK &&
        stringField(objectField(run, "app"), "slug") === ACTIONS_APP,
    )
    .toSorted((a, b) => startOf(a).localeCompare(startOf(b)));
  return runs.at(-1) ?? null;
}

export function releaseProblem({
  branch,
  behindBy,
  checkRuns,
}: ReleaseHead): string | null {
  if (behindBy === null) {
    return `GitHub did not say whether this commit holds all of ${BASE}: run this job again.`;
  }
  if (behindBy > 0) {
    return `This commit is ${behindBy} commit(s) behind ${BASE}: release-please is about to update the pull request. Verify its new commit.`;
  }
  const check = newestCheck(checkRuns);
  const start = `gh workflow run verify-release.yml --ref ${branch}`;
  if (check === null) {
    return `This commit has not been verified. Start "Verify the release" from the Actions tab, or with: ${start}. If it already runs, wait: it runs this check again when it ends.`;
  }
  if (stringField(check, "status") !== "completed") {
    return `"Verify the release" is about to end on this commit: it runs this check again by itself.`;
  }
  const conclusion = stringField(check, "conclusion");
  return conclusion === "success"
    ? null
    : `"Verify the release" ended on this commit with "${conclusion ?? "no conclusion"}". Fix the cause on ${BASE}, or start it again with: ${start}`;
}

function api(path: string): JsonObject {
  const answer = execFileSync("gh", ["api", path], { encoding: "utf8" });
  return parseJsonObject(answer, path);
}

if (process.argv[1] === import.meta.filename) {
  const { SHA: sha, BRANCH: branch, GITHUB_REPOSITORY: repo } = process.env;
  if (!sha || !branch || !repo) {
    throw new Error("SHA, BRANCH and GITHUB_REPOSITORY must be set");
  }
  const { behind_by: behindBy } = api(
    `repos/${repo}/compare/${BASE}...${sha}?per_page=1`,
  );
  const { check_runs: checkRuns } = api(
    `repos/${repo}/commits/${sha}/check-runs?check_name=${RELEASE_CHECK}&filter=all&per_page=100`,
  );
  const problem = releaseProblem({
    branch,
    behindBy: typeof behindBy === "number" ? behindBy : null,
    checkRuns: Array.isArray(checkRuns) ? checkRuns : [],
  });
  if (problem === null) {
    console.log(`${NAME}: ${sha} was verified`);
  } else {
    console.log(`::error title=The release is not verified::${problem}`);
    process.exitCode = 1;
  }
}

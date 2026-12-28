import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

import {
  isJsonObject,
  type JsonObject,
  objectField,
  parseJsonObject,
  stringField,
} from "../lib/json.mts";

const NAME = "stranded";
const NO_RUNNER = "was not acquired by Runner";
const PASSED = "success";
const STOPPED = new Set(["failure", "cancelled"]);
const VERDICTS = /(?:^| \/ )(?:ci-ok|release-ok)$/u;
const MAIN = "main";
const PULL_REQUEST = "pull_request";
const MAX_ATTEMPTS = 3;
const MACOS_STATUS = "macOS checks";
const CI = "CI";
const CI_OK = "ci-ok";

export const MACOS_CLOSINGS: Readonly<
  Record<string, { gate: string; job: string }>
> = {
  [CI]: { gate: "macOS gate", job: "end-to-end macOS" },
  Performance: { gate: "performance gate", job: "performance" },
};

export type Job = {
  id: number;
  name: string;
  conclusion: string;
  annotations: readonly string[];
};

export type EndedRun = {
  id: number;
  workflow: string;
  event: string;
  branch: string;
  sha: string;
  attempt: number;
  newest: { id: number; sha: string };
  jobs: readonly Job[];
};

export type Decision =
  | { action: "leave" | "rerun" | "verified"; why: string }
  | { action: "close"; gate: number; job: string; why: string };

function leave(why: string): Decision {
  return { action: "leave", why };
}

function gotNoRunner(job: Job): boolean {
  return job.annotations.some((message) => message.includes(NO_RUNNER));
}

function namesOf(jobs: readonly Job[]): string {
  return jobs.map(({ name }) => name).join(", ");
}

function closingOf(
  run: EndedRun,
  stranded: readonly Job[],
): { gate: number; job: string } | null {
  if (run.branch !== MAIN || run.event === PULL_REQUEST) return null;
  const closing = MACOS_CLOSINGS[run.workflow];
  if (closing === undefined) return null;
  if (stranded.some(({ name }) => name !== closing.job)) return null;
  const gate = run.jobs.find(
    ({ name, conclusion }) => name === closing.gate && conclusion === PASSED,
  );
  return gate === undefined ? null : { gate: gate.id, job: closing.job };
}

function decideWithoutFailure(run: EndedRun): Decision {
  const passed = run.jobs.some(
    ({ name, conclusion }) => name === CI_OK && conclusion === PASSED,
  );
  return passed &&
    run.workflow === CI &&
    run.branch === MAIN &&
    run.event !== PULL_REQUEST
    ? { action: "verified", why: `${CI_OK} passed` }
    : leave("no job failed");
}

export function decide(run: EndedRun): Decision {
  const stopped = run.jobs.filter(({ conclusion }) => STOPPED.has(conclusion));
  if (stopped.length === 0) return decideWithoutFailure(run);

  const stranded = stopped.filter((job) => gotNoRunner(job));
  const broken = stopped.filter(
    (job) => !gotNoRunner(job) && !VERDICTS.test(job.name),
  );
  if (broken.length > 0) {
    const beside =
      stranded.length > 0
        ? `; no runner took ${namesOf(stranded)}, which says nothing of the code`
        : "";
    return leave(`failed on its own: ${namesOf(broken)}${beside}`);
  }
  if (stranded.length === 0) return leave("every job got a runner");

  const missing = `no runner took ${namesOf(stranded)}`;
  if (
    stranded.some(({ name }) => name === MACOS_CLOSINGS[run.workflow]?.gate)
  ) {
    return leave(`${missing}, whose rerun would close the run`);
  }
  const replaced = run.newest.id !== run.id;
  if (replaced && run.newest.sha === run.sha) {
    return leave(`${missing}; run ${run.newest.id} checks the same commit`);
  }
  if (!replaced && run.attempt < MAX_ATTEMPTS) {
    return { action: "rerun", why: missing };
  }
  const reason = replaced
    ? `${missing}; a newer commit took over`
    : `${missing} in ${run.attempt} attempts`;
  const closing = closingOf(run, stranded);
  return closing === null
    ? leave(reason)
    : { action: "close", ...closing, why: reason };
}

function gh(args: readonly string[]): string {
  return execFileSync("gh", args, { encoding: "utf8" });
}

function get(path: string): JsonObject {
  return parseJsonObject(gh(["api", path]), path);
}

function listField(object: JsonObject, key: string): JsonObject[] {
  const value = object[key];
  return Array.isArray(value) ? value.filter(isJsonObject) : [];
}

function numberField(object: JsonObject, key: string): number {
  const value = object[key];
  if (typeof value !== "number") throw new Error(`${key} is not a number`);
  return value;
}

function textField(object: JsonObject, key: string): string {
  const value = stringField(object, key);
  if (value === null) throw new Error(`${key} is not a string`);
  return value;
}

function annotationsOf(repo: string, job: number): string[] {
  const path = `repos/${repo}/check-runs/${job}/annotations`;
  const answer: unknown = JSON.parse(gh(["api", path]));
  if (!Array.isArray(answer)) return [];
  return answer
    .filter(isJsonObject)
    .map((annotation) => stringField(annotation, "message") ?? "");
}

function newestRun(
  repo: string,
  event: JsonObject,
): { id: number; sha: string } {
  const branch = encodeURIComponent(textField(event, "head_branch"));
  const workflow = numberField(event, "workflow_id");
  const isPullRequest = textField(event, "event") === PULL_REQUEST;
  const { workflow_runs: runs } = get(
    `repos/${repo}/actions/workflows/${workflow}/runs?per_page=30&branch=${branch}`,
  );
  const newest = (Array.isArray(runs) ? runs : [])
    .filter(isJsonObject)
    .find(
      (run) => (stringField(run, "event") === PULL_REQUEST) === isPullRequest,
    );
  const found = newest ?? event;
  return { id: numberField(found, "id"), sha: textField(found, "head_sha") };
}

function readRun(repo: string, event: JsonObject): EndedRun {
  const id = numberField(event, "id");
  const attempt = numberField(event, "run_attempt");
  const answer = get(
    `repos/${repo}/actions/runs/${id}/attempts/${attempt}/jobs?per_page=100`,
  );
  return {
    id,
    workflow: textField(event, "name"),
    event: textField(event, "event"),
    branch: textField(event, "head_branch"),
    sha: textField(event, "head_sha"),
    attempt,
    newest: newestRun(repo, event),
    jobs: listField(answer, "jobs").map((job) => {
      const jobId = numberField(job, "id");
      const conclusion = stringField(job, "conclusion") ?? "";
      return {
        id: jobId,
        name: textField(job, "name"),
        conclusion,
        annotations: STOPPED.has(conclusion) ? annotationsOf(repo, jobId) : [],
      };
    }),
  };
}

function markCommit(
  { repo, run }: { repo: string; run: EndedRun },
  { state, description }: { state: "pending" | "success"; description: string },
): void {
  const fields = {
    context: MACOS_STATUS,
    state,
    description,
    target_url: `https://github.com/${repo}/actions/runs/${run.id}`,
  };
  gh([
    "api",
    "--method",
    "POST",
    `repos/${repo}/statuses/${run.sha}`,
    ...Object.entries(fields).flatMap(([key, value]) => [
      "-f",
      `${key}=${value}`,
    ]),
  ]);
}

function isMarkedUnverified(repo: string, sha: string): boolean {
  const status = get(`repos/${repo}/commits/${sha}/status?per_page=100`);
  return listField(status, "statuses").some(
    (mark) =>
      stringField(mark, "context") === MACOS_STATUS &&
      stringField(mark, "state") !== PASSED,
  );
}

function apply(repo: string, run: EndedRun, decision: Decision): void {
  if (decision.action === "rerun") {
    gh(["run", "rerun", String(run.id), "--failed", "--repo", repo]);
  }
  if (decision.action === "verified" && isMarkedUnverified(repo, run.sha)) {
    markCommit(
      { repo, run },
      {
        state: PASSED,
        description: "The macOS checks passed on this commit.",
      },
    );
  }
  if (decision.action === "close") {
    const gate = `repos/${repo}/actions/jobs/${decision.gate}/rerun`;
    gh(["api", "--method", "POST", gate]);
    if (run.workflow === CI) {
      markCommit(
        { repo, run },
        {
          state: "pending",
          description: `Not verified: no macOS machine took "${decision.job}". No beta can be cut from it.`,
        },
      );
    }
  }
}

if (process.argv[1] === import.meta.filename) {
  const { GITHUB_EVENT_PATH: eventPath, GITHUB_REPOSITORY: repo } = process.env;
  if (!eventPath || !repo) {
    throw new Error("GITHUB_EVENT_PATH and GITHUB_REPOSITORY must be set");
  }
  const event = parseJsonObject(readFileSync(eventPath, "utf8"), eventPath);
  const run = readRun(repo, objectField(event, "workflow_run"));
  const decision = decide(run);
  const line = `${run.workflow} run ${run.id}, attempt ${run.attempt}: ${decision.action}, ${decision.why}`;
  console.log(`${NAME}: ${line}`);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary !== undefined) appendFileSync(summary, `${line}\n`);
  apply(repo, run, decision);
}

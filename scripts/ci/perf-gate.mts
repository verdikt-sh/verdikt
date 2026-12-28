import { appendFileSync, readFileSync } from "node:fs";

import { BENCHMARK, recordedCommits } from "../perf/benchmark.mts";

const NAME = "perf-gate";
const BY_HAND = "workflow_dispatch";

export type Night = {
  event: string;
  sha: string;
  noRunner: boolean;
  history: string;
};

export function measures({ event, sha, noRunner, history }: Night): {
  due: boolean;
  why: string;
} {
  if (noRunner) {
    return {
      due: false,
      why: `No macOS machine took the job "performance", so ${sha} was not measured. This says nothing of the code: the next night tries again.`,
    };
  }
  if (event === BY_HAND) return { due: true, why: `${sha}: asked by hand.` };
  return recordedCommits(history, BENCHMARK).includes(sha)
    ? { due: false, why: `${sha} was already measured: nothing to do.` }
    : { due: true, why: `${sha} has no figures yet.` };
}

if (process.argv[1] === import.meta.filename) {
  const { EVENT, GITHUB_SHA, NO_RUNNER, HISTORY } = process.env;
  if (!EVENT || !GITHUB_SHA || !HISTORY) {
    throw new Error("EVENT, GITHUB_SHA and HISTORY must be set");
  }
  const { due, why } = measures({
    event: EVENT,
    sha: GITHUB_SHA,
    noRunner: NO_RUNNER === "true",
    history: readFileSync(HISTORY, "utf8"),
  });
  console.log(`${NAME}: ${why}`);
  const { GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary } = process.env;
  if (output !== undefined) appendFileSync(output, `due=${due}\n`);
  if (summary !== undefined) appendFileSync(summary, `${why}\n`);
}

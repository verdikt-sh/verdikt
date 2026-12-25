import { isJsonObject, parseJsonObject, stringField } from "../lib/json.mts";

const NAME = "ci-ok";
const PASSED = "success";
const SKIPPED = "skipped";

export const BLOCKING_JOBS = [
  "lint",
  "unit",
  "integration",
  "e2e",
  "e2e-macos",
];

export type JobResults = Record<string, string>;

export function jobResults(needs: string): JobResults {
  const parsed = parseJsonObject(needs, "the NEEDS variable");
  return Object.fromEntries(
    Object.entries(parsed).flatMap(([job, value]) => {
      const result = isJsonObject(value) ? stringField(value, "result") : null;
      return result === null ? [] : [[job, result]];
    }),
  );
}

export function gateProblems(
  results: JobResults,
  maySkip: readonly string[],
): string[] {
  return BLOCKING_JOBS.flatMap((job) => {
    const result = results[job];
    if (result === PASSED) return [];
    if (result === undefined) return [`${job}: no result`];
    if (result !== SKIPPED) return [`${job}: ${result}`];
    return maySkip.includes(job)
      ? []
      : [`${job}: skipped, though this run needed it`];
  });
}

if (process.argv[1] === import.meta.filename) {
  const results = jobResults(process.env.NEEDS ?? "");
  const maySkip = (process.env.MAY_SKIP ?? "").split(" ").filter(Boolean);
  console.log(`${NAME}: ${JSON.stringify(results)}`);
  console.log(`${NAME}: may be skipped: ${maySkip.join(", ") || "none"}`);
  const problems = gateProblems(results, maySkip);
  for (const problem of problems) console.error(`${NAME}: ${problem}`);
  if (problems.length > 0) process.exitCode = 1;
}

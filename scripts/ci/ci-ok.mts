import {
  isJsonObject,
  type JsonObject,
  objectField,
  parseJsonArray,
  parseJsonObject,
  stringField,
} from "../lib/json.mts";

const NAME = "ci-ok";
const PASSED = "success";
const SKIPPED = "skipped";
const PLAN = "plan";
const EVERY_NEED = "--every-need";

export const BLOCKING_JOBS = [
  PLAN,
  "lint",
  "unit",
  "integration",
  "e2e",
  "e2e-macos",
];

function plannedSkips(needs: JsonObject): string[] {
  const plan = objectField(needs, PLAN);
  if (stringField(plan, "result") !== PASSED) return [];
  const skip = stringField(objectField(plan, "outputs"), "skip");
  if (skip === null || skip === "") return [];
  return parseJsonArray(skip, "the plan's skip output").filter(
    (job) => typeof job === "string",
  );
}

export function gateProblems(
  needs: JsonObject,
  jobs: readonly string[] = BLOCKING_JOBS,
): string[] {
  const maySkip = plannedSkips(needs);
  return jobs.flatMap((job) => {
    const found = needs[job];
    const result = isJsonObject(found) ? stringField(found, "result") : null;
    if (result === null) return [`${job}: no result`];
    if (result === SKIPPED) {
      return maySkip.includes(job)
        ? []
        : [`${job}: skipped, though the plan does not leave it out`];
    }
    if (result !== PASSED) return [`${job}: ${result}`];
    const { replaced } = objectField(objectField(needs, job), "outputs");
    return replaced === "true"
      ? [`${job}: left to a newer commit, so nothing says this one passed`]
      : [];
  });
}

if (process.argv[1] === import.meta.filename) {
  const needs = parseJsonObject(process.env.NEEDS ?? "", "the NEEDS variable");
  console.log(`${NAME}: ${JSON.stringify(needs, null, 2)}`);
  const everyNeed = process.argv.includes(EVERY_NEED);
  const problems = gateProblems(
    needs,
    everyNeed ? Object.keys(needs) : BLOCKING_JOBS,
  );
  for (const problem of problems) console.error(`${NAME}: ${problem}`);
  if (problems.length > 0) process.exitCode = 1;
}

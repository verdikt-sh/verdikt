import { createHash } from "node:crypto";

import {
  isJsonObject,
  type JsonObject,
  objectField,
  stringField,
  stringsField,
} from "../lib/json.mts";

export interface LawFailure {
  oracle: string;
  law: string;
  statement: string;
  authority: string;
  checkpoint: string;
  expected: string;
  observed: string;
  start: string | null;
  actions: string[];
  spec: string;
  packageDir: string;
  replay: string;
  foundBy: string;
}

type Found = Pick<LawFailure, "packageDir" | "foundBy">;

interface FailedTest {
  oracle: string;
  title: string;
  message: string;
}

export interface TestResults {
  passed: number;
  failed: FailedTest[];
  skipped: string[];
}

const FINGERPRINT_LENGTH = 12;
const VANISHED_LAW = "same-history-same-observations";
const LAW = /Law `([^`]+)` is broken at checkpoint `([^`]+)`/u;
const LAW_VALUE = /\blaw: \{\s*id: \\?'([^'\\]+)/u;
const ORACLE_TITLE = /^(?:exhaustive )?oracle: /u;

export function sequenceTextOf({
  start,
  actions,
}: Pick<LawFailure, "start" | "actions">): string {
  return [...(start === null ? [] : [`[${start}]`]), ...actions].join(" > ");
}

export function fingerprintOf(parts: readonly string[]): string {
  return createHash("sha256")
    .update(JSON.stringify(parts))
    .digest("hex")
    .slice(0, FINGERPRINT_LENGTH);
}

export function failureFingerprint(failure: LawFailure): string {
  return fingerprintOf([failure.oracle, failure.law, sequenceTextOf(failure)]);
}

export function neverStable({ law }: Pick<LawFailure, "law">): boolean {
  return law === VANISHED_LAW;
}

export function lawIn(message: string): string | null {
  return (LAW.exec(message) ?? LAW_VALUE.exec(message))?.[1] ?? null;
}

function failureIn(
  failure: JsonObject,
  { report, found }: { report: JsonObject; found: Found },
): LawFailure {
  const law = objectField(failure, "law");
  return {
    oracle: stringField(report, "oracle") ?? "unnamed",
    law: stringField(law, "id") ?? "unnamed",
    statement: stringField(law, "statement") ?? "",
    authority: stringField(law, "authority") ?? "",
    checkpoint: stringField(failure, "checkpoint") ?? "",
    expected: stringField(failure, "expected") ?? "",
    observed:
      stringField(failure, "observed") ?? stringField(failure, "offence") ?? "",
    start: stringField(failure, "start"),
    actions: stringsField(failure, "actions"),
    spec: stringField(report, "spec") ?? "",
    replay: stringField(failure, "replay") ?? "",
    ...found,
  };
}

export function reportedFailures(
  report: JsonObject,
  found: Found,
): LawFailure[] {
  const every = Array.isArray(report.failures)
    ? report.failures
    : [report.failure];
  return every
    .filter(isJsonObject)
    .map((failure) => failureIn(failure, { report, found }));
}

export function holdsInOrder(
  actions: readonly string[],
  wanted: readonly string[],
): boolean {
  let found = 0;
  for (const action of actions) if (action === wanted[found]) found += 1;
  return found === wanted.length;
}

function failedTest(assertion: JsonObject): FailedTest {
  const [suite = ""] = stringsField(assertion, "ancestorTitles");
  return {
    oracle: suite.replace(ORACLE_TITLE, ""),
    title: stringField(assertion, "title") ?? "",
    message: stringsField(assertion, "failureMessages").join("\n"),
  };
}

export function testResultsOf(report: JsonObject | null): TestResults | null {
  if (report === null || !Array.isArray(report.testResults)) return null;
  const files = report.testResults.filter(isJsonObject);
  const assertions = files.flatMap(({ assertionResults }) =>
    Array.isArray(assertionResults)
      ? assertionResults.filter(isJsonObject)
      : [],
  );
  const failed = assertions
    .filter(({ status }) => status === "failed")
    .map(failedTest);
  const unloaded = files
    .filter(
      ({ status, assertionResults }) =>
        status === "failed" &&
        Array.isArray(assertionResults) &&
        assertionResults.length === 0,
    )
    .map((file) => ({
      oracle: "",
      title: "the spec did not load",
      message: stringField(file, "message") ?? "",
    }));
  return {
    passed: assertions.filter(({ status }) => status === "passed").length,
    failed: [...failed, ...unloaded],
    skipped: assertions
      .filter(({ status }) => status !== "failed" && status !== "passed")
      .map((assertion) => stringField(assertion, "title") ?? ""),
  };
}

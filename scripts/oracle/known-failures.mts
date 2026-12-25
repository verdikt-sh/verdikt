import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  isJsonObject,
  type JsonObject,
  parseJsonArray,
  stringField,
  stringsField,
} from "../lib/json.mts";
import {
  failureFingerprint,
  type LawFailure,
  sequenceTextOf,
} from "./law-failure.mts";
import type { Ledger } from "./night-ledger.mts";

export interface AcceptedFailure {
  spec: string;
  oracle: string;
  law: string;
  start: string;
  actions: string[];
  reason: string;
  source: string;
}

type Sequence = Pick<AcceptedFailure, "oracle" | "law" | "start" | "actions">;

export const ACCEPTED_FILE = "src/test-utils/oracle-accepted.json";

const SOURCE = /ADR-\d{4}|#\d+|\/issues\/\d+/u;
const REPLAYS_TO_BE_GONE = 3;

function acceptedIn(value: unknown, path: string): AcceptedFailure {
  const entry: JsonObject = isJsonObject(value) ? value : {};
  const text = (name: string): string => {
    const found = stringField(entry, name);
    if (found === null || found.trim() === "") {
      throw new Error(`An accepted failure of ${path} has no ${name}`);
    }
    return found;
  };
  const accepted = {
    spec: text("spec"),
    oracle: text("oracle"),
    law: text("law"),
    start: text("start"),
    actions: stringsField(entry, "actions"),
    reason: text("reason"),
    source: text("source"),
  };
  if (!SOURCE.test(accepted.source)) {
    throw new Error(
      `The accepted failure ${accepted.law} of ${path} names no ADR and no issue`,
    );
  }
  return accepted;
}

export function readAccepted(
  repo: string,
  files: readonly string[],
): AcceptedFailure[] {
  return files.flatMap((path) =>
    parseJsonArray(readFileSync(join(repo, path), "utf8"), path).map((entry) =>
      acceptedIn(entry, path),
    ),
  );
}

export function isAccepted(
  failure: LawFailure,
  accepted: readonly AcceptedFailure[],
): boolean {
  return accepted.some(
    (one) =>
      one.oracle === failure.oracle &&
      one.law === failure.law &&
      sequenceTextOf(one) === sequenceTextOf(failure),
  );
}

export class KnownFailures {
  readonly #before: readonly LawFailure[];
  readonly #accepted: readonly AcceptedFailure[];
  readonly #ledger: Ledger;

  public constructor(
    ledger: Ledger,
    {
      before,
      accepted,
    }: {
      before: readonly LawFailure[];
      accepted: readonly AcceptedFailure[];
    },
  ) {
    this.#ledger = ledger;
    this.#before = before;
    this.#accepted = accepted;
  }

  public sequences(): Sequence[] {
    const met = this.#failures().flatMap((failure) =>
      failure.start === null ? [] : [{ ...failure, start: failure.start }],
    );
    const every: readonly Sequence[] = [...met, ...this.#accepted];
    return every
      .map(({ oracle, law, start, actions }) => ({
        oracle,
        law,
        start,
        actions,
      }))
      .toSorted((left, right) => left.actions.length - right.actions.length);
  }

  public lawsOf(specPath: string): string[] {
    const failures = this.#failures().filter(
      ({ packageDir, spec }) => join(packageDir, spec) === specPath,
    );
    const accepted = this.#accepted.filter(({ spec }) => spec === specPath);
    return [...new Set([...failures, ...accepted].map(({ law }) => law))];
  }

  #failures(): LawFailure[] {
    const open = this.#before.filter((failure) => {
      const replays = this.#ledger.replays.get(failureFingerprint(failure));
      return replays === undefined || replays.passed < REPLAYS_TO_BE_GONE;
    });
    return [
      ...open,
      ...[...this.#ledger.failures.values()].map(({ failure }) => failure),
    ];
  }
}

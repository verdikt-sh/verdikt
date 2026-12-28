import type { CostReportInput } from "@repo/sdk";
import { useState } from "react";

import { useCostReports } from "~/api/cost.queries";
import {
  type AnsweredRows,
  inputsUnder,
  type OpenPaths,
} from "~/features/insights/lib/cost-rows";

type Answers = ReadonlyMap<string, AnsweredRows>;

function isSame(one: Answers, other: Answers): boolean {
  return (
    one.size === other.size &&
    [...one].every(([id, { rows }]) => other.get(id)?.rows === rows)
  );
}

export function useRowReports(
  input: CostReportInput,
  open: OpenPaths,
): Answers {
  const asked = inputsUnder(input, open);
  const reports = useCostReports(asked.map((one) => one.input));
  const [held, setHeld] = useState<Answers>(new Map());
  const answers: Answers = new Map(
    asked.flatMap(({ id, input: { by } }, index) => {
      const report = reports[index];
      const answer =
        report === undefined ? held.get(id) : { by, rows: report.rows };
      return answer === undefined ? [] : [[id, answer] as const];
    }),
  );
  if (!isSame(answers, held)) {
    setHeld(answers);
  }
  return answers;
}

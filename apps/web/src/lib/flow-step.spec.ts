import { expect, it } from "vitest";

import { runsInSession } from "~/lib/flow-step";

it("tells the steps that run in an agent session, a skill or a workflow, from the others", () => {
  const kinds = ["skill", "workflow", "script", "ask", "choose", "flow"];

  expect(kinds.filter((kind) => runsInSession({ kind }))).toEqual([
    "skill",
    "workflow",
  ]);
});

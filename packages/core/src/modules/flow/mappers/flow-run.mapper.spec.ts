import { FlowExpansionDomainService } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { FlowRunMapper } from "@repo/core/modules/flow/mappers/flow-run.mapper";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-12-03T10:00:00.123Z");

function rowWith(flowSnapshot: string) {
  return {
    session_id: "0190a3c2-7b1e-7c00-9000-000000000001",
    flow_ref: JSON.stringify({
      v: 1,
      value: { level: "project", repoPath: "/code/platform", name: "ship" },
    }),
    flow_snapshot: flowSnapshot,
    step_index: 0,
    next_session_id: null,
    created_at: AT,
    updated_at: AT,
  };
}

const SAVED_BEFORE_ARGS = JSON.stringify({
  v: 1,
  value: {
    name: "ship",
    argument: "add a button",
    steps: [
      {
        skill: "research",
        transition: "goes-on",
        model: "haiku",
        effort: "high",
      },
      { skill: "implement", transition: "waits", model: "opus", effort: "max" },
    ],
  },
});

describe("FlowRunMapper", () => {
  const mapper = new FlowRunMapper();

  it("reads a run saved before steps had args as steps with no args, which still receive the flow's text", () => {
    const run = mapper.toDomain(rowWith(SAVED_BEFORE_ARGS));

    expect(run.snapshot.steps.map(({ skill, args }) => [skill, args])).toEqual([
      ["research", null],
      ["implement", null],
    ]);
    expect(
      new FlowExpansionDomainService().stepStart(run.snapshot, 1).prompt,
    ).toBe("/implement add a button");
  });

  it("keeps each step's args through a save and a read", () => {
    const run = mapper.toDomain(rowWith(SAVED_BEFORE_ARGS));
    const withArgs = mapper.toDomain(
      rowWith(
        JSON.stringify({
          v: 2,
          value: {
            ...run.snapshot,
            steps: run.snapshot.steps.map((step, index) => ({
              ...step,
              args: index === 0 ? "scope $ARGUMENTS" : null,
            })),
          },
        }),
      ),
    );

    const again = mapper.toDomain({
      ...rowWith(""),
      ...mapper.toPersistence(withArgs),
      created_at: AT,
      updated_at: AT,
    });

    expect(again.snapshot.steps.map(({ args }) => args)).toEqual([
      "scope $ARGUMENTS",
      null,
    ]);
  });
});

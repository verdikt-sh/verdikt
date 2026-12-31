import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { SnapshotStep } from "@repo/core/modules/flow/domain/flow/flow.types";
import { beforeEach, describe, expect, it } from "vitest";

const AT = new Date("2026-12-01T10:00:00.000Z");

function skill(id: string): SnapshotStep {
  return {
    kind: "skill",
    mcp: [],
    tools: [],
    agent: null,
    notify: null,
    confirm: false,
    foreach: null,
    variantStep: null,
    id,
    skill: id,
    args: null,
    transition: "waits",
    model: "opus",
    effort: "high",
    session: "new",
    outputs: null,
    route: null,
  };
}

describe("FlowRunAggregate, the labels its steps find", () => {
  let run: FlowRunAggregate;

  beforeEach(() => {
    run = FlowRunAggregate.start({
      id: "run-1",
      taskId: "task-1",
      parent: null,
      sessionId: "session-0",
      ref: { level: "project", repoPath: "/code/platform", name: "triage" },
      source: { kind: "working-tree" },
      snapshot: {
        name: "triage",
        argument: "",
        argumentSecret: false,
        labels: [
          {
            key: "client",
            value: { kind: "output", step: "identify", key: "client" },
          },
        ],
        inputs: [],
        steps: [skill("identify"), skill("answer")],
        launch: null,
        skills: null,
        brought: [],
        skillVersions: [],
        toolTrust: null,
        outside: null,
      },
      at: AT,
    });
    run.saved();
  });

  function found(): string[] {
    const labels = run.labelsFound().flatMap(({ props }) => props.labels);
    run.saved();
    return labels.map(({ key, value }) => `${key}=${value ?? ""}`);
  }

  function returns(value: string, seq = 0): void {
    run.recordOutput({ seq, output: { key: "client", value }, at: AT });
  }

  function goesOn(fromSeq = 0): void {
    run.advance({ fromSeq, nextSessionId: "next", at: AT });
  }

  function playsAgain(): void {
    run.cancel(AT);
    run.restart({ index: 0, args: null, nextSessionId: "again", at: AT });
    expect(run.currentStep()).toMatchObject({ stepId: "identify", seq: 2 });
  }

  it("tells the value a step ends with, once", () => {
    returns("nova");
    expect(found()).toEqual([]);
    returns("orbit");
    goesOn();

    expect(found()).toEqual(["client=orbit"]);
    returns("orbit", 1);
    expect(found()).toEqual([]);
    run.cancel(AT);
    expect(found()).toEqual([]);
  });

  it("tells the same value again when the step plays again and ends with it", () => {
    returns("nova");
    goesOn();
    found();
    playsAgain();
    expect(found()).toEqual([]);

    returns("nova", 2);
    goesOn(2);

    expect(found()).toEqual(["client=nova"]);
  });

  it("tells nothing of a step that failed until it is retried and ends well", () => {
    returns("nova");
    run.stepFailed({ seq: 0, reason: "session-lost", at: AT });
    expect(found()).toEqual([]);

    run.rerun({ seq: 0, sessionId: "again", at: AT });
    expect(found()).toEqual([]);
    goesOn();

    expect(found()).toEqual(["client=nova"]);
  });

  it("does not tell an earlier play again when the last one is taken back", () => {
    returns("nova");
    goesOn();
    found();
    playsAgain();
    found();

    expect(run.takeBack(2, AT)).toBe(true);

    expect(found()).toEqual([]);
  });
});

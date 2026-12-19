import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  InputValue,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowExpansionDomainService } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { FlowInputDomainService } from "@repo/core/modules/flow/domain/services/flow-input/flow-input.domain-service";
import {
  FlowReferenceDomainService,
  MASK,
} from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { FlowRunViewService } from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.service";
import { describe, expect, it } from "vitest";

const LAUNCHED = new Date("2026-12-01T10:00:00.000Z");

const references = new FlowReferenceDomainService();
const view = new FlowRunViewService(
  new FlowExpansionDomainService(
    new StepIdDomainService(),
    new FlowInputDomainService(),
    references,
  ),
  references,
);

const UPGRADE: SnapshotStep = {
  kind: "skill",
  id: "upgrade",
  skill: "upgrade",
  args: "${{ item }}",
  transition: "goes-on",
  model: "opus",
  effort: "high",
  session: "new",
  foreach: "${{ inputs.hosts }}",
  outputs: null,
  route: null,
};

function launchedWith(hosts: InputValue): FlowRunAggregate {
  const run = FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    sessionId: "session-0",
    ref: { level: "project", repoPath: "/code/platform", name: "upgrade" },
    source: { kind: "working-tree" },
    snapshot: {
      name: "upgrade",
      argument: "",
      inputs: [hosts],
      steps: [UPGRADE],
      launch: null,
    },
    at: LAUNCHED,
  });
  run.saved();
  return run;
}

describe("FlowRunViewService", () => {
  it("labels each item run of a task's run with its item", () => {
    const run = launchedWith({
      name: "hosts",
      value: "alpha\nbeta",
      type: "text",
      secret: false,
    });

    expect(view.node(run).steps.map(({ item }) => item)).toEqual([
      { index: 0, count: 2, label: "alpha" },
    ]);
  });

  it("masks the label of an item run whose list reads a secret", () => {
    const run = launchedWith({
      name: "hosts",
      value: "alpha\nbeta",
      type: "text",
      secret: true,
    });

    expect(view.node(run).steps.map(({ item }) => item)).toEqual([
      { index: 0, count: 2, label: MASK },
    ]);
  });
});

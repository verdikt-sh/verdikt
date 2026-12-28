import type { FlowSummary } from "@repo/sdk";
import type { Label } from "@repo/sdk/label";
import { describe, expect, it } from "vitest";

import {
  flowSetLabels,
  pickedBeside,
  takenKeys,
  withDraftLabels,
} from "~/lib/new-task-labels";

const ACME: Label = { key: "client", value: "acme" };
const URGENT: Label = { key: "urgent", value: null };

it("keeps one value for a key, in the order the task will show", () => {
  const labels = withDraftLabels([ACME, URGENT], {
    set: [
      { key: "client", value: "nova" },
      { key: "budget", value: "q1" },
    ],
    remove: [],
  });

  expect(labels).toEqual([
    { key: "budget", value: "q1" },
    { key: "client", value: "nova" },
    URGENT,
  ]);
});

it("removes a label by its key", () => {
  expect(
    withDraftLabels([ACME, URGENT], { set: [], remove: ["client"] }),
  ).toEqual([URGENT]);
});

const CLIENT_INPUT: FlowSummary["inputs"][number] = {
  name: "client",
  types: ["text"],
  required: false,
  default: null,
  label: null,
  description: null,
  options: [],
  many: false,
  min: null,
  max: null,
  items: null,
  secret: false,
  suggests: false,
  strict: false,
  budget: null,
};

const REPORT: Pick<FlowSummary, "inputs" | "labels"> = {
  inputs: [CLIENT_INPUT],
  labels: [
    { key: "client", value: { kind: "input", name: "client" } },
    { key: "project", value: { kind: "text", text: "reports" } },
  ],
};

const TRIAGE: Pick<FlowSummary, "labels"> = {
  labels: [
    {
      key: "client",
      value: { kind: "output", step: "identify", key: "client" },
    },
  ],
};

const PROJECT = { key: "project", value: "reports" };

describe("the labels a flow sets", () => {
  it("follows what is typed in the field of the flow", () => {
    expect(flowSetLabels(REPORT, { client: "acme" })).toEqual([
      { key: "client", value: "acme", by: null },
      { ...PROJECT, by: null },
    ]);
    expect(flowSetLabels(REPORT, { client: "" })).toEqual([
      { ...PROJECT, by: null },
    ]);
  });

  it("names the step that will find a value", () => {
    expect(flowSetLabels(TRIAGE, {})).toEqual([
      { key: "client", value: null, by: "identify" },
    ]);
  });

  it("drops what was picked for a key the flow sets", () => {
    expect(
      pickedBeside(
        [
          { key: "client", value: "nova" },
          { key: "urgent", value: null },
        ],
        takenKeys(REPORT),
      ),
    ).toEqual([{ key: "urgent", value: null }]);
  });
});

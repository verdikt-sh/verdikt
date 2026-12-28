import type { FlowSummary } from "@repo/sdk";
import type { Label } from "@repo/sdk/label";
import { describe, expect, it } from "vitest";

import { flowInTaskOf } from "~/lib/flow-in-task";

const CLIENT: FlowSummary["inputs"][number] = {
  name: "client",
  types: ["text"],
  required: true,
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
const NOTE = { ...CLIENT, name: "note", required: false };
const REPORT: Pick<FlowSummary, "token" | "inputs" | "labels"> = {
  token: "/report",
  inputs: [CLIENT, NOTE],
  labels: [
    { key: "client", value: { kind: "input", name: "client" } },
    { key: "project", value: { kind: "text", text: "reports" } },
  ],
};
const ACME: Label = { key: "client", value: "acme" };
const NOVA: Label = { key: "client", value: "nova" };

type Given = Partial<Parameters<typeof flowInTaskOf>[1]>;

function started(given: Given = {}, flow = REPORT) {
  return flowInTaskOf(flow, {
    prompt: "/report",
    labels: [ACME],
    edited: {},
    byName: false,
    ...given,
  });
}

function namesOf({ fields }: ReturnType<typeof flowInTaskOf>): string[] {
  return fields.map(({ name }) => name);
}

describe("a flow launched in a task that has labels", () => {
  it("shows the value of the task for the input of a label, and leaves it to the host", () => {
    const start = started();

    expect(namesOf(start)).toEqual(["client"]);
    expect(start).toMatchObject({
      values: { client: "acme" },
      prompt: "/report",
      inputs: null,
      changes: [],
    });
  });

  it("names the values when the host is not told the task", () => {
    expect(started({ byName: true })).toMatchObject({
      prompt: "/report",
      inputs: { client: "acme" },
      changes: [],
    });
  });

  it("changes the label of the task to the one typed in the field", () => {
    expect(started({ edited: { client: " nova " } })).toMatchObject({
      prompt: "/report",
      inputs: { client: "nova" },
      changes: [{ from: ACME, to: NOVA }],
    });
  });

  it("changes it to the one typed after the token, which then has no field", () => {
    const start = started({ prompt: "/report nova" });

    expect(namesOf(start)).toEqual([]);
    expect(start).toMatchObject({
      prompt: "/report nova",
      inputs: null,
      changes: [{ from: ACME, to: NOVA }],
    });
  });

  it("moves what follows the token to its input once a field changed", () => {
    const flow = { ...REPORT, inputs: [NOTE, CLIENT] };
    const given = { prompt: "/report for Monday", edited: { client: "nova" } };

    expect(started(given, flow)).toMatchObject({
      prompt: "/report",
      inputs: { note: "for Monday", client: "nova" },
    });
  });

  it.each([
    ["the field is emptied", { edited: { client: "" } }],
    ["only the case differs", { edited: { client: "ACME" } }],
    ["the task lacks the key", { labels: [], prompt: "/report nova" }],
  ])("changes nothing when %s", (_case, given) => {
    expect(started(given).changes).toEqual([]);
  });

  it("names the fixed labels the task has with another value", () => {
    const audit: Label = { key: "project", value: "audit" };

    expect(started().others).toEqual([]);
    expect(started({ labels: [audit] }).others).toEqual([
      { from: audit, to: { key: "project", value: "reports" } },
    ]);
    expect(
      started({ labels: [{ key: "project", value: "Reports" }] }).others,
    ).toEqual([]);
  });

  it("carries what the fields show to a task of its own", () => {
    expect(started().inOwnTask).toEqual({
      prompt: "/report",
      inputs: { client: "acme" },
    });
    expect(started({ prompt: "/report nova" }).inOwnTask).toEqual({
      prompt: "/report nova",
      inputs: null,
    });
  });

  it("changes a key the task has without a value", () => {
    const labels = [{ key: "client", value: null }];

    expect(namesOf(started({ labels }))).toEqual([]);
    expect(started({ labels, prompt: "/report nova" }).changes).toEqual([
      { from: { key: "client", value: null }, to: NOVA },
    ]);
  });

  it("shows no field for a value the input cannot take", () => {
    const tier = { ...CLIENT, types: ["choice" as const], options: ["nova"] };
    const flow = { ...REPORT, inputs: [tier] };

    expect(namesOf(started({}, flow))).toEqual([]);
    expect(namesOf(started({ labels: [NOVA] }, flow))).toEqual(["client"]);
  });
});

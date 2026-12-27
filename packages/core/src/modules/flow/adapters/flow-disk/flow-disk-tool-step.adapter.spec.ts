import { FakeFlowDiskAdapter } from "@repo/core/modules/flow/adapters/flow-disk/fake-flow-disk.adapter";
import { describe, expect, it } from "vitest";

const disk = new FakeFlowDiskAdapter();

function read(...lines: string[]) {
  const text = [
    "version: 2",
    "steps:",
    "  - skill: plan",
    ...lines.map((line) => `  ${line}`),
    "",
  ].join("\n");
  return disk.parsed({ file: "ship.yaml", text });
}

function stepOf(...lines: string[]) {
  const file = read(...lines);
  expect(file?.problem).toBeNull();
  return file?.definition?.steps[1];
}

function reasonOf(...lines: string[]): string {
  return read(...lines)?.problem?.reason ?? "";
}

describe("a tool: step as a flow file writes it", () => {
  it("reads its tool, its inputs as text, its approval and its route, and is placed at its line", () => {
    expect(
      stepOf(
        "- tool: clients/find",
        "  id: find",
        "  with:",
        "    client: ${{ inputs.client }}",
        "    limit: 10",
        "    exact: false",
        "    tags: [new, 3]",
        "  confirm: true",
        "  notify: ./scripts/slack.sh",
        "  next: { ok: end, failed: plan }",
        "  max: 2",
      ),
    ).toEqual({
      kind: "tool",
      id: "find",
      tool: "clients/find",
      given: {
        kind: "named",
        values: {
          client: "${{ inputs.client }}",
          limit: "10",
          exact: "false",
          tags: ["new", "3"],
        },
      },
      foreach: null,
      outputs: null,
      confirm: true,
      notify: { path: "scripts/slack.sh", with: {}, secrets: [] },
      place: expect.objectContaining({ line: 4 }),
      route: expect.objectContaining({ max: 2 }),
    });
  });

  it("reads a list under with: as arguments, and no with: as no value", () => {
    expect(stepOf("- tool: stats", "  with: [--limit, 10]")).toMatchObject({
      given: { kind: "arguments", values: ["--limit", "10"] },
    });
    expect(stepOf("- tool: stats")).toMatchObject({
      given: { kind: "named", values: {} },
    });
  });

  it("reads a foreach: played one item at a time", () => {
    expect(
      stepOf(
        "- tool: clients/find",
        "  with: { client: '${{ item }}' }",
        "  foreach: [Ada, Bob]",
        "  max_parallel: 1",
      ),
    ).toMatchObject({ foreach: '["Ada","Bob"]' });
  });

  it.each([
    {
      key: "outputs",
      line: "  outputs: { id: { type: text } }",
      reason:
        "the header of a tool says its outputs, so a tool: step takes no outputs:",
    },
    {
      key: "secrets",
      line: "  secrets: [API_KEY]",
      reason:
        "the header of a tool says its secrets, so a tool: step takes no secrets:",
    },
    {
      key: "timeout",
      line: "  timeout: 5m",
      reason:
        "the header of a tool says its timeout, so a tool: step takes no timeout:",
    },
    {
      key: "on_fail",
      line: "  on_fail: { goto: plan, max: 1 }",
      reason:
        "a tool: step takes only id:, with:, confirm:, foreach:, max_parallel:, next:, max: and notify:",
    },
    {
      key: "args",
      line: "  args: hello",
      reason:
        "a tool: step takes only id:, with:, confirm:, foreach:, max_parallel:, next:, max: and notify:",
    },
    {
      key: "a map in with",
      line: "  with: { client: { name: Ada } }",
      reason:
        "each input of with: takes text, a number, true or false, or a list of them",
    },
    {
      key: "text in with",
      line: "  with: Ada",
      reason:
        "with: is a map of the tool's inputs to values, or a list of arguments",
    },
    {
      key: "an unknown key",
      line: "  wiht: { client: Ada }",
      reason: "Unknown key `wiht`.",
    },
  ])("refuses $key", ({ line, reason }) => {
    expect(reasonOf("- tool: clients/find", line)).toContain(reason);
  });

  it("refuses an expression as the name of the tool, and a second kind", () => {
    expect(reasonOf("- tool: ${{ inputs.tool }}")).toContain(
      "a tool: line takes no ${{ }}: the launch says which tools will run",
    );
    expect(reasonOf("- tool: stats", "  run: ./stats.sh")).toContain(
      "a step is one of skill:, run:, tool:, ask:, choose:, merge:, flow: or workflow:",
    );
  });
});

describe("the tools: a skill step names", () => {
  it("are tools and folders of tools, with or without the last /", () => {
    expect(
      stepOf("- skill: review", "  tools: [clients/, stats]"),
    ).toMatchObject({ kind: "skill", tools: ["clients", "stats"] });
    expect(stepOf("- skill: review")).toMatchObject({ tools: [] });
  });

  it("are refused twice, with an expression, out of a list, or on a script", () => {
    expect(reasonOf("- skill: review", "  tools: [stats, stats]")).toContain(
      "tools: names each tool once",
    );
    expect(
      reasonOf("- skill: review", "  tools: ['${{ inputs.tool }}']"),
    ).toContain("tools: takes no ${{ }}: it names tools or folders of tools");
    expect(reasonOf("- skill: review", "  tools: stats")).toContain(
      "tools: is a list of tools and folders of tools",
    );
    expect(reasonOf("- run: ./stats.sh", "  tools: [stats]")).not.toBe("");
  });
});

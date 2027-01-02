import type { FlowSnapshot } from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  GivenValue,
  GivenValues,
} from "@repo/core/modules/flow/domain/flow/tool-step.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FrozenStepDomainService } from "@repo/core/modules/flow/domain/services/frozen-step/frozen-step.domain-service";
import { ToolStepDomainService } from "@repo/core/modules/flow/domain/services/tool-step/tool-step.domain-service";
import {
  frozenToolStep,
  offeredTool,
  toolInput,
  toolStep,
} from "@repo/core/test-utils/tool-step-testing";
import { describe, expect, it } from "vitest";

const service = new ToolStepDomainService(
  new FlowReferenceDomainService(),
  new FrozenStepDomainService(),
);

const FIND = offeredTool("clients/find", {
  inputs: [
    toolInput("client", { required: true }),
    toolInput("limit", { type: "number", min: 1, max: 50 }),
    toolInput("sort", { type: "choice", options: ["name", "date"] }),
    toolInput("exact", { type: "switch" }),
    toolInput("tags", { type: "choice", options: ["new", "old"], many: true }),
    toolInput("region", { required: true, default: "eu" }),
  ],
  outputs: [{ name: "id", type: "text", required: true }],
});
const RAW = offeredTool("stats");
const BROKEN = offeredTool("broken", { problem: "inputs: is not a map" });
const TOOLS = [FIND, RAW, BROKEN, offeredTool("clients/add")];

function named(values: Record<string, GivenValue>): GivenValues {
  return { kind: "named", values };
}

function given(tool: string, values: GivenValues): string | null {
  return service.problemOf({
    step: toolStep(tool, { given: values }),
    index: 1,
    tools: TOOLS,
  });
}

describe("ToolStepDomainService", () => {
  it.each([
    {
      what: "a tool nobody wrote",
      tool: "clients/ad",
      values: named({}),
      problem: "Step 2 runs clients/ad, which is not a tool.",
    },
    {
      what: "a folder of tools",
      tool: "clients",
      values: named({}),
      problem: "Step 2 runs clients, which is not a tool.",
    },
    {
      what: "a tool whose header does not read",
      tool: "broken",
      values: named({}),
      problem:
        "Step 2 runs broken, a tool with a problem: inputs: is not a map",
    },
    {
      what: "a required input left out",
      tool: "clients/find",
      values: named({ limit: "3" }),
      problem:
        'Step 2 runs clients/find without its input "client", which is required.',
    },
    {
      what: "a required input left empty",
      tool: "clients/find",
      values: named({ client: " " }),
      problem:
        'Step 2 runs clients/find without its input "client", which is required.',
    },
    {
      what: "an input the tool does not have",
      tool: "clients/find",
      values: named({ client: "Ada", limt: "3" }),
      problem:
        'Step 2 gives clients/find the input "limt", which it does not have. Did you mean "limit"?',
    },
    {
      what: "a named input for a tool that declares none",
      tool: "stats",
      values: named({ client: "Ada" }),
      problem:
        'Step 2 gives stats the input "client", but the tool declares no input: write with: as a list of arguments.',
    },
    {
      what: "arguments for a tool that has inputs",
      tool: "clients/find",
      values: { kind: "arguments" as const, values: ["Ada"] },
      problem:
        "Step 2 gives clients/find a list of arguments, but the tool has inputs: name each one in with:.",
    },
    {
      what: "a list for one value",
      tool: "clients/find",
      values: named({ client: ["Ada", "Bob"] }),
      problem:
        'Step 2 gives the input "client" of clients/find a list, but it takes one value.',
    },
    {
      what: "text for a number",
      tool: "clients/find",
      values: named({ client: "Ada", limit: "many" }),
      problem:
        'Step 2 gives the input "limit" of clients/find the value "many", which is not a number.',
    },
    {
      what: "a number past its max",
      tool: "clients/find",
      values: named({ client: "Ada", limit: "51" }),
      problem:
        'Step 2 gives the input "limit" of clients/find the value "51", which is outside its min and max.',
    },
    {
      what: "a value that is not an option",
      tool: "clients/find",
      values: named({ client: "Ada", sort: "size" }),
      problem:
        'Step 2 gives the input "sort" of clients/find the value "size", which is not one of its options.',
    },
    {
      what: "one bad value of a list",
      tool: "clients/find",
      values: named({ client: "Ada", tags: ["new", "older"] }),
      problem:
        'Step 2 gives the input "tags" of clients/find the value "older", which is not one of its options.',
    },
    {
      what: "a switch that is neither true nor false",
      tool: "clients/find",
      values: named({ client: "Ada", exact: "yes" }),
      problem:
        'Step 2 gives the input "exact" of clients/find the value "yes", which is not true or false.',
    },
  ])("refuses $what", ({ tool, values, problem }) => {
    expect(given(tool, values)).toBe(problem);
  });

  it.each([
    {
      what: "every type written right, a required input with a default left out",
      tool: "clients/find",
      values: named({
        client: "Ada",
        limit: "3",
        sort: "date",
        exact: "false",
        tags: ["new", "old"],
      }),
    },
    {
      what: "a reference where a type is asked, checked only once it is filled",
      tool: "clients/find",
      values: named({
        client: "${{ inputs.client }}",
        limit: "${{ inputs.limit }}",
      }),
    },
    {
      what: "arguments for a tool with no input",
      tool: "stats",
      values: { kind: "arguments" as const, values: ["--limit", "10"] },
    },
    { what: "nothing at all for a tool with no input", tool: "stats" },
  ])("takes $what", ({ tool, values = named({}) }) => {
    expect(given(tool, values)).toBeNull();
  });

  it("finds a name of tools: that is neither a tool nor a folder of tools", () => {
    const step = {
      kind: "skill" as const,
      id: null,
      skill: "review",
      args: null,
      transition: "waits" as const,
      model: null,
      effort: null,
      session: "new" as const,
      foreach: null,
      keep: null,
      state: [],
      budget: null,
      workspace: "shared" as const,
      outputs: null,
      confirm: false,
      mcp: [],
      agent: null,
      notify: null,
      place: null,
      route: null,
    };
    const problemOf = (...tools: string[]) =>
      service.namesProblem({
        step: { ...step, tools },
        index: 0,
        tools: TOOLS,
      });

    expect(problemOf("clients", "stats", "clients/find")).toBeNull();
    expect(problemOf("clients", "client")).toBe(
      "Step 1 names client in its tools:, which is neither a tool nor a folder of tools.",
    );
  });

  it("gives a step the outputs its tool declares, and none to one whose tool declares none", () => {
    const [found, raw] = service.completed(
      [toolStep("clients/find"), toolStep("stats")],
      TOOLS,
    );

    expect(found).toMatchObject({
      outputs: [{ key: "id", type: "text", required: false, secret: false }],
    });
    expect(raw).toMatchObject({ outputs: null });
  });

  it("freezes the version of the tool a step runs, and those a folder of tools: holds", () => {
    const frozen = service.snapshotOf(
      toolStep("clients/find", {
        given: named({ client: "Ada" }),
        confirm: true,
      }),
      { id: "find", tools: TOOLS, scripts: new Map(), variantStep: null },
    );

    expect(frozen).toMatchObject({
      kind: "tool",
      id: "find",
      tool: {
        name: "clients/find",
        level: "project",
        fingerprint: "print-of-clients/find",
      },
      given: named({ client: "Ada" }),
      confirm: true,
      outputs: [{ key: "id" }],
    });
    expect(
      service
        .namedBy(["clients", "stats"], TOOLS)
        .map(({ name, versions }) => [name, versions.map((one) => one.name)]),
    ).toEqual([
      ["clients", ["clients/find", "clients/add"]],
      ["stats", ["stats"]],
    ]);
  });

  it.each([
    { names: [], line: null },
    { names: ["stats"], line: "For this step, use the tools stats." },
    {
      names: ["clients", "stats"],
      line: "For this step, use the tools clients/ and stats.",
    },
    {
      names: ["clients/find", "clients", "stats"],
      line: "For this step, use the tools clients/find, clients/ and stats.",
    },
  ])(
    "tells a step the tools it names, a folder by its slash: $line",
    ({ names, line }) => {
      expect(service.namedLine(service.namedBy(names, TOOLS))).toBe(line);
    },
  );

  describe("the values of a step that starts", () => {
    const snapshot: FlowSnapshot = {
      name: "ship",
      argument: "",
      argumentSecret: false,
      labels: [],
      inputs: [
        { name: "client", value: "Ada", type: "text", secret: false },
        { name: "token", value: "s3cret", type: "text", secret: true },
      ],
      steps: [],
      launch: null,
      skills: null,
      brought: [],
      skillVersions: [],
      toolTrust: null,
      outside: null,
    };
    const at = {
      round: 1,
      outputs: {},
      item: null,
      variants: {},
    };
    const step = frozenToolStep("find", {
      given: named({
        client: "${{ inputs.client }}",
        key: "k-${{ inputs.token }}",
        tags: ["new", "${{ inputs.client }}"],
      }),
    });

    it("are filled for the tool, and shown without their secrets", () => {
      expect(service.valuesOf(step, { snapshot, at })).toEqual(
        named({ client: "Ada", key: "k-s3cret", tags: ["new", "Ada"] }),
      );
      expect(service.shownOf(step, { snapshot, at })).toEqual(
        named({ client: "Ada", key: "k-••••", tags: ["new", "Ada"] }),
      );
    });

    it("read as text under the name of the tool, with no secret", () => {
      expect(service.payloadOf(step, { snapshot, at })).toBe(
        "find\n\nclient: Ada\nkey: k-••••\ntags: new, Ada",
      );
      expect(service.payloadOf(frozenToolStep("stats"), { snapshot, at })).toBe(
        "stats",
      );
    });
  });
});

import { FlowService } from "@repo/core/modules/flow/flow.service";
import { IN_MEMORY_COPIES } from "@repo/core/modules/script/adapters/script-disk/in-memory-script-disk.adapter";
import { SuggestFlowInputCommand } from "@repo/core/modules/script/commands/suggest-flow-input/suggest-flow-input.command";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import type { SuggestAnswer } from "@repo/core/modules/script/services/suggest-run/suggest-run.service";
import {
  bootFlows,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import {
  fakeScriptsOf,
  type FakeScripts,
} from "@repo/core/test-utils/script-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ISSUES = "#!/bin/sh\ngh issue list --json number,title\n";
const SHIP = [
  "inputs:",
  "  issue: { type: [url, text], suggest: ./scripts/issues.sh }",
  "steps:",
  "  - skill: implement",
  "    args: ${{ inputs.issue }}",
  "",
].join("\n");
const COMMAND = {
  command: "/bin/sh",
  args: [`${IN_MEMORY_COPIES}1/issues.sh`],
};

describe("SuggestRunService", () => {
  let bed: FlowBed;
  let fakes: FakeScripts;

  beforeEach(async () => {
    bed = await bootFlows({ imports: [CoreScriptModule] });
    fakes = fakeScriptsOf(bed.module);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
    ]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/issues.sh": ISSUES });
    fakes.scripts.write(`${FLOW_BED_ROOT}/scripts/issues.sh`, ISSUES);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function suggest(
    query = "login",
    input = "issue",
  ): Promise<SuggestAnswer | null> {
    return bed.commands.execute(
      new SuggestFlowInputCommand({
        startRef: null,
        repoId: bed.repoId,
        flow: "ship",
        input,
        query,
      }),
    );
  }

  async function approve(): Promise<void> {
    const launch = {
      repoId: bed.repoId,
      prompt: "/ship",
      choices: {
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
      },
      inputs: null,
      from: "base",
      startRef: null,
      taskId: null,
    } as const;
    const flows = bed.module.get(FlowService);
    const { questions } = await flows.prepare(launch);
    await expect(flows.trust({ ...launch, questions })).resolves.toBe(1);
  }

  it("never runs an untrusted suggest script and asks for it instead", async () => {
    await expect(suggest()).resolves.toEqual({ kind: "untrusted" });
    expect(fakes.processes.spawned).toEqual([]);
  });

  it("runs once the scripts of the flow are approved at its launch, with no approval of its own", async () => {
    fakes.processes.answerRun(COMMAND, { output: "[]" });

    await approve();

    await expect(suggest()).resolves.toEqual({
      kind: "suggestions",
      suggestions: [],
    });
  });

  it("runs the approved script with the query on stdin and keeps the https links of what it proposes", async () => {
    let stdin = "";
    fakes.processes.answerRun(COMMAND, {
      output: (input) => {
        stdin = input;
        return JSON.stringify([
          {
            value: "NW-482",
            label: "Fix the login",
            url: "https://example.com/482",
          },
          { value: "NW-483", url: "http://example.com/483" },
          { label: "no value" },
        ]);
      },
    });
    await approve();

    await expect(suggest()).resolves.toEqual({
      kind: "suggestions",
      suggestions: [
        {
          value: "NW-482",
          label: "Fix the login",
          url: "https://example.com/482",
        },
        { value: "NW-483", label: "NW-483", url: null },
      ],
    });
    expect(JSON.parse(stdin)).toEqual({
      query: "login",
      flow: "ship",
      input: "issue",
    });
    expect(fakes.processes.spawned).toEqual([
      expect.objectContaining({ cwd: FLOW_BED_ROOT }),
    ]);
  });

  it("keeps fifty suggestions", async () => {
    fakes.processes.answerRun(COMMAND, {
      output: JSON.stringify(
        Array.from({ length: 80 }, (_, index) => ({ value: `NW-${index}` })),
      ),
    });
    await approve();

    const answer = await suggest();

    expect(
      answer?.kind === "suggestions" ? answer.suggestions : [],
    ).toHaveLength(50);
  });

  it("answers a failure when the script exits badly or prints no JSON array", async () => {
    await approve();
    fakes.processes.answerRun(COMMAND, { code: 1 });
    await expect(suggest()).resolves.toEqual({
      kind: "failed",
      reason: "exited",
    });
    fakes.processes.answerRun(COMMAND, { output: "{}" });
    await expect(suggest()).resolves.toEqual({
      kind: "failed",
      reason: "invalid",
    });
  });

  it("stops the play still running for the same field when a newer query comes", async () => {
    await approve();
    const first = suggest("log");
    await expect.poll(() => fakes.processes.spawned.length).toBe(1);
    fakes.processes.answerRun(COMMAND, { output: "[]" });

    const second = await suggest("login");

    await expect(first).resolves.toEqual({
      kind: "failed",
      reason: "superseded",
    });
    expect(second).toEqual({ kind: "suggestions", suggestions: [] });
  });

  it("refuses a script whose file in the main checkout is not the one approved", async () => {
    await approve();
    fakes.scripts.write(`${FLOW_BED_ROOT}/scripts/issues.sh`, "echo changed\n");

    await expect(suggest()).resolves.toEqual({
      kind: "failed",
      reason: "changed",
    });
    expect(fakes.processes.spawned).toEqual([]);
  });

  it("answers nothing for an input without a suggest script", async () => {
    await expect(suggest("login", "base")).resolves.toBeNull();
  });
});

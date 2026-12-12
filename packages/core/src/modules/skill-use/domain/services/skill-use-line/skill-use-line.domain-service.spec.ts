import { VersionedJsonFromNewerVersionException } from "@repo/core/libs/exceptions/exception";
import { SkillUseLineDomainService } from "@repo/core/modules/skill-use/domain/services/skill-use-line/skill-use-line.domain-service";
import type { SkillUse } from "@repo/core/modules/skill-use/domain/skill-use/skill-use.types";
import { describe, expect, it } from "vitest";

const lines = new SkillUseLineDomainService();

const IN_A_FLOW: SkillUse = {
  id: "0190a3c2-7b1e-7c00-a000-000000000001",
  at: new Date("2026-12-06T09:30:00.000Z"),
  member: "0190a3c2-7b1e-7c00-b000-000000000001",
  org: "0190a3c2-7b1e-7c00-c000-000000000001",
  skill: "agent-skills:review",
  level: "organisation",
  caller: "flow",
  flow: "agent-skills:ship",
  flowLevel: "organisation",
  flowRun: "0190a3c2-7b1e-7c00-9000-000000000001",
  flowStep: 1,
  flowSteps: 3,
  repo: "verdikt",
  task: "0190a3c2-7b1e-7c00-8000-000000000001",
  session: "0190a3c2-7b1e-7c00-9000-000000000001",
  conversation: "401cbf4b-03df-48ae-84af-625937e0eec1",
  model: "opus",
  effort: "high",
};

const ALONE: SkillUse = {
  ...IN_A_FLOW,
  skill: "zebra-note",
  level: "personal",
  caller: "agent",
  flow: null,
  flowLevel: null,
  flowRun: null,
  flowStep: null,
  flowSteps: null,
  repo: null,
  conversation: null,
  model: null,
  effort: null,
};

describe("SkillUseLineDomainService", () => {
  it("writes a skill use as one line of versioned JSON, version 1 first, with no line break", () => {
    const line = lines.lineOf(IN_A_FLOW);

    expect(line).not.toContain("\n");
    expect(JSON.parse(line)).toEqual({
      v: 1,
      value: {
        id: "0190a3c2-7b1e-7c00-a000-000000000001",
        at: "2026-12-06T09:30:00.000Z",
        member: "0190a3c2-7b1e-7c00-b000-000000000001",
        org: "0190a3c2-7b1e-7c00-c000-000000000001",
        skill: "agent-skills:review",
        level: "organisation",
        caller: "flow",
        flow: "agent-skills:ship",
        flowLevel: "organisation",
        flowRun: "0190a3c2-7b1e-7c00-9000-000000000001",
        flowStep: 1,
        flowSteps: 3,
        repo: "verdikt",
        task: "0190a3c2-7b1e-7c00-8000-000000000001",
        session: "0190a3c2-7b1e-7c00-9000-000000000001",
        conversation: "401cbf4b-03df-48ae-84af-625937e0eec1",
        model: "opus",
        effort: "high",
      },
    });
    expect(line.startsWith('{"v":1,')).toBe(true);
  });

  it.each([
    { kind: "in a flow", use: IN_A_FLOW },
    { kind: "out of a flow, with nothing known of its repo", use: ALONE },
  ])("reads back the skill use it wrote $kind", ({ use }) => {
    expect(lines.useOf(lines.lineOf(use))).toEqual(use);
  });

  it("reads a line written before the number of steps was kept, with none", () => {
    const before = lines.lineOf(IN_A_FLOW).replace('"flowSteps":3,', "");

    expect(lines.useOf(before)).toEqual({ ...IN_A_FLOW, flowSteps: null });
  });

  it.each([
    { kind: "a cut line", text: lines.lineOf(IN_A_FLOW).slice(0, 40) },
    { kind: "an empty line", text: "" },
    {
      kind: "a line with an unknown caller",
      text: lines
        .lineOf(IN_A_FLOW)
        .replace('"caller":"flow"', '"caller":"robot"'),
    },
    {
      kind: "a line with a date it cannot read",
      text: lines
        .lineOf(IN_A_FLOW)
        .replace("2026-12-06T09:30:00.000Z", "yesterday"),
    },
  ])("reads nothing from $kind", ({ text }) => {
    expect(lines.useOf(text)).toBeNull();
  });

  it("says a line of a newer version is one it cannot read yet, instead of reading nothing from it", () => {
    const newer = lines.lineOf(IN_A_FLOW).replace('"v":1', '"v":2');

    expect(() => lines.useOf(newer)).toThrow(
      VersionedJsonFromNewerVersionException,
    );
  });
});

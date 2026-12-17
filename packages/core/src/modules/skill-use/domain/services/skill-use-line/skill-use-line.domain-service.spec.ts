import { VersionedJsonFromNewerVersionException } from "@repo/core/libs/exceptions/exception";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { SkillUseLineDomainService } from "@repo/core/modules/skill-use/domain/services/skill-use-line/skill-use-line.domain-service";
import type {
  FlowStepStart,
  SkillUse,
} from "@repo/core/modules/skill-use/domain/skill-use/skill-use.types";
import { describe, expect, it } from "vitest";
import { z } from "zod";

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

const FLOW_STEP_START: FlowStepStart = {
  id: "0190a3c2-7b1e-7c00-a000-000000000002",
  at: new Date("2026-12-06T09:40:00.000Z"),
  member: "0190a3c2-7b1e-7c00-b000-000000000001",
  org: "0190a3c2-7b1e-7c00-c000-000000000001",
  flow: "agent-skills:ship",
  flowLevel: "organisation",
  run: "0190a3c2-7b1e-7c00-9000-000000000001",
  task: "0190a3c2-7b1e-7c00-8000-000000000001",
  step: 2,
  steps: 3,
  repo: null,
};

const IN_A_FLOW_VALUE = {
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
};

describe("SkillUseLineDomainService", () => {
  it("writes a skill use as one line of versioned JSON, version 2 first, with no line break", () => {
    const line = lines.lineOf(IN_A_FLOW);

    expect(line).not.toContain("\n");
    expect(JSON.parse(line)).toEqual({
      v: 2,
      value: { kind: "skill use", ...IN_A_FLOW_VALUE },
    });
    expect(line.startsWith('{"v":2,')).toBe(true);
  });

  it.each([
    { kind: "in a flow", use: IN_A_FLOW },
    { kind: "out of a flow, with nothing known of its repo", use: ALONE },
  ])("reads back the skill use it wrote $kind", ({ use }) => {
    expect(lines.entryOf(lines.lineOf(use))).toEqual({
      kind: "skill use",
      use,
    });
  });

  it("writes a flow step start as one line of version 2 of its own kind, and reads it back as a flow step start, not a skill use", () => {
    const line = lines.flowStepStartLineOf(FLOW_STEP_START);

    expect(line).not.toContain("\n");
    expect(JSON.parse(line)).toEqual({
      v: 2,
      value: {
        kind: "flow step start",
        id: "0190a3c2-7b1e-7c00-a000-000000000002",
        at: "2026-12-06T09:40:00.000Z",
        member: "0190a3c2-7b1e-7c00-b000-000000000001",
        org: "0190a3c2-7b1e-7c00-c000-000000000001",
        flow: "agent-skills:ship",
        flowLevel: "organisation",
        run: "0190a3c2-7b1e-7c00-9000-000000000001",
        task: "0190a3c2-7b1e-7c00-8000-000000000001",
        step: 2,
        steps: 3,
        repo: null,
      },
    });
    expect(lines.entryOf(line)).toEqual({
      kind: "flow step start",
      start: FLOW_STEP_START,
    });
  });

  it("reads a skill use line of version 1, written before flow step starts were kept, as a skill use", () => {
    const before = JSON.stringify({ v: 1, value: IN_A_FLOW_VALUE });

    expect(lines.entryOf(before)).toEqual({
      kind: "skill use",
      use: IN_A_FLOW,
    });
  });

  it("reads a line of version 1 written before the number of steps was kept, with none", () => {
    const { flowSteps: _flowSteps, ...value } = IN_A_FLOW_VALUE;
    const before = JSON.stringify({ v: 1, value });

    expect(lines.entryOf(before)).toEqual({
      kind: "skill use",
      use: { ...IN_A_FLOW, flowSteps: null },
    });
  });

  it("leaves a flow step start line to wait for the update of an app that knows only version 1, which never takes it for a skill use", () => {
    const olderApp = versionedJson(z.unknown());

    expect(() =>
      olderApp.parse(lines.flowStepStartLineOf(FLOW_STEP_START)),
    ).toThrow(VersionedJsonFromNewerVersionException);
  });

  it("reads nothing from a flow step start line with a step past the flow's last", () => {
    const past = lines
      .flowStepStartLineOf(FLOW_STEP_START)
      .replace('"step":2', '"step":3');

    expect(lines.entryOf(past)).toBeNull();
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
    {
      kind: "a line of a kind it does not know",
      text: lines
        .lineOf(IN_A_FLOW)
        .replace('"kind":"skill use"', '"kind":"robot"'),
    },
  ])("reads nothing from $kind", ({ text }) => {
    expect(lines.entryOf(text)).toBeNull();
  });

  it("says a line of a newer version is one it cannot read yet, instead of reading nothing from it", () => {
    const newer = lines.lineOf(IN_A_FLOW).replace('"v":2', '"v":3');

    expect(() => lines.entryOf(newer)).toThrow(
      VersionedJsonFromNewerVersionException,
    );
  });
});

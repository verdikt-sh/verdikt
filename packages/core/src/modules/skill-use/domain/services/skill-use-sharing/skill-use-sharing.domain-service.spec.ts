import { SkillUseSharingDomainService } from "@repo/core/modules/skill-use/domain/services/skill-use-sharing/skill-use-sharing.domain-service";
import type {
  SkillUse,
  FlowStepStart,
} from "@repo/core/modules/skill-use/domain/skill-use/skill-use.types";
import { describe, expect, it } from "vitest";

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const OTHER_ORG = "0193f5a0-7c1e-7a00-8000-000000000002";

const USE: SkillUse = {
  id: "0193f5a0-7c1e-7a00-8000-0000000000a1",
  at: new Date("2026-12-06T09:30:00.000Z"),
  member: "alex",
  org: ORG,
  skill: "review-pr",
  level: "organisation",
  caller: "flow",
  flow: "ship",
  flowLevel: "project",
  flowRun: "run-1",
  flowStep: 2,
  flowSteps: 4,
  repo: "verdikt",
  task: "task-1",
  session: "session-1",
  conversation: "conversation-1",
  model: "opus",
  effort: "high",
};

const SHARED = {
  id: USE.id,
  at: "2026-12-06T09:30:00.000Z",
  skill: "review-pr",
  level: "organisation",
  caller: "flow",
  flow: "ship",
  flowLevel: "project",
  flowRun: "run-1",
  flowStep: 2,
  flowSteps: 4,
  repo: "verdikt",
  task: "task-1",
  session: "session-1",
  conversation: "conversation-1",
  model: "opus",
  effort: "high",
};

describe("SkillUseSharingDomainService", () => {
  const sharing = new SkillUseSharingDomainService();

  it("shares an organisation or project skill of the organisation's task, without the member or the organisation", () => {
    expect(sharing.shared(USE, { orgId: ORG, taskOrgId: ORG })).toEqual(SHARED);
    expect(
      sharing.shared(
        { ...USE, level: "project" },
        { orgId: ORG, taskOrgId: ORG },
      ),
    ).toEqual({ ...SHARED, level: "project" });
  });

  it("shares a call outside any flow as it is", () => {
    const outside = {
      caller: "person",
      flow: null,
      flowLevel: null,
      flowRun: null,
      flowStep: null,
      flowSteps: null,
    } as const;

    expect(
      sharing.shared({ ...USE, ...outside }, { orgId: ORG, taskOrgId: ORG }),
    ).toEqual({ ...SHARED, ...outside });
  });

  it("never shares a personal skill", () => {
    expect(
      sharing.shared(
        { ...USE, level: "personal" },
        { orgId: ORG, taskOrgId: ORG },
      ),
    ).toBeNull();
  });

  it("empties the flow of a call that fell in a personal flow", () => {
    expect(
      sharing.shared(
        { ...USE, flowLevel: "personal" },
        { orgId: ORG, taskOrgId: ORG },
      ),
    ).toEqual({
      ...SHARED,
      flow: null,
      flowLevel: null,
      flowRun: null,
      flowStep: null,
      flowSteps: null,
    });
  });

  it("keeps back the call of a task another organisation owns, whatever the line says", () => {
    expect(
      sharing.shared(USE, { orgId: ORG, taskOrgId: OTHER_ORG }),
    ).toBeNull();
    expect(
      sharing.shared(
        { ...USE, org: OTHER_ORG },
        { orgId: ORG, taskOrgId: ORG },
      ),
    ).toEqual(SHARED);
  });

  it("falls back on the line's organisation when the task is gone", () => {
    expect(sharing.shared(USE, { orgId: ORG, taskOrgId: null })).toEqual(
      SHARED,
    );
    expect(
      sharing.shared(
        { ...USE, org: OTHER_ORG },
        { orgId: ORG, taskOrgId: null },
      ),
    ).toBeNull();
  });

  describe("a flow step start", () => {
    const START: FlowStepStart = {
      id: "0193f5a0-7c1e-7a00-a000-000000000002",
      at: new Date("2026-12-06T09:40:00.000Z"),
      member: "0193f5a0-7c1e-7a00-b000-000000000001",
      org: ORG,
      flow: "ship",
      flowLevel: "project",
      run: "0193f5a0-7c1e-7a00-9000-000000000001",
      task: "0193f5a0-7c1e-7a00-c000-000000000001",
      step: 2,
      steps: 3,
      repo: "verdikt",
    };

    it("shares the flow step start of an organisation or project flow of the organisation's task, without the member or the organisation", () => {
      expect(
        sharing.sharedFlowStepStart(START, { orgId: ORG, taskOrgId: ORG }),
      ).toEqual({
        id: "0193f5a0-7c1e-7a00-a000-000000000002",
        at: "2026-12-06T09:40:00.000Z",
        flow: "ship",
        flowLevel: "project",
        run: "0193f5a0-7c1e-7a00-9000-000000000001",
        task: "0193f5a0-7c1e-7a00-c000-000000000001",
        step: 2,
        steps: 3,
        repo: "verdikt",
      });
    });

    it("never shares the flow step start of a personal flow", () => {
      expect(
        sharing.sharedFlowStepStart(
          { ...START, flowLevel: "personal" },
          { orgId: ORG, taskOrgId: ORG },
        ),
      ).toBeNull();
    });

    it("keeps back the flow step start of a task another organisation owns, and falls back on the line's organisation when the task is gone", () => {
      expect(
        sharing.sharedFlowStepStart(START, {
          orgId: ORG,
          taskOrgId: OTHER_ORG,
        }),
      ).toBeNull();
      expect(
        sharing.sharedFlowStepStart(
          { ...START, org: OTHER_ORG },
          { orgId: ORG, taskOrgId: null },
        ),
      ).toBeNull();
    });
  });
});

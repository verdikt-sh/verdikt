import {
  type AgentProviderPort,
  AgentProviderService,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  AGENT_DESCRIPTIONS,
  AGENT_NAMES,
  TASK_AGENT,
} from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe.each(AGENT_NAMES.map((name) => ({ name })))(
  "AgentProviderPort contract ($name)",
  ({ name }) => {
    let bed: TaskCreationBed;
    let agent: AgentProviderPort;

    beforeAll(async () => {
      bed = await bootTaskCreation();
      agent = bed.module.get(AgentProviderService, { strict: false }).get(name);
    });

    afterAll(async () => {
      await bed.module.close();
    });

    it("carries the description listed under its id", () => {
      expect(agent.description).toBe(
        AGENT_DESCRIPTIONS.find(({ id }) => id === name),
      );
      expect(agent.description.label).not.toBe("");
      expect(agent.description.icon).toMatch(/^M/u);
    });

    it("can be started, as a session or unattended", () => {
      expect(agent.sessions ?? agent.unattended).not.toBeNull();
    });

    it("goes on from a conversation of a step only when it can resume one", () => {
      const { capabilities } = agent.description.step;
      const goesOn = agent.sessions?.resumes ?? false;

      expect(goesOn || !capabilities.includes("resume")).toBe(true);
    });

    it("counts the tokens of a step only when it reads its conversation", () => {
      const { capabilities } = agent.description.step;
      const reads = agent.sessions?.conversation != null;

      expect(reads || !capabilities.includes("usage")).toBe(true);
    });

    it("answers whether it is installed without starting a session", async () => {
      await expect(agent.find()).resolves.not.toMatchObject({ path: "" });
    });
  },
);

describe("the agent of a task", () => {
  it("is Claude Code, for the flows already written", () => {
    expect(TASK_AGENT).toBe("claude");
  });
});

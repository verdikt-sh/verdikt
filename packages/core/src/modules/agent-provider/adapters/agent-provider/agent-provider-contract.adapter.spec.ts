import {
  type AgentEvent,
  type AgentProviderPort,
  AgentProviderService,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  AGENT_BEFORE_NAMES,
  AGENT_DESCRIPTIONS,
  AGENT_NAMES,
} from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { modelOwnerOf } from "@repo/sdk/step-model";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const EVENTS = [
  "session-started",
  "prompt-expanded",
  "prompt-submitted",
  "tool-started",
  "permission-asked",
  "answer-asked",
  "tool-ended",
  "tool-failed",
  "notified",
  "subagent-ended",
  "model-switched",
  "reply-ended",
  "reply-failed",
  "reply-interrupted",
  "session-ended",
] as const satisfies readonly AgentEvent[];

function namesIn(agent: AgentProviderPort): [string, AgentEvent][] {
  return EVENTS.flatMap((event) =>
    (agent.sessions?.status?.namesOf(event) ?? []).map(
      (said): [string, AgentEvent] => [said, event],
    ),
  );
}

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

    it("knows its own models by how they start, and no other agent claims them", () => {
      const prefixes = agent.description.modelPrefixes;

      expect(prefixes.length).toBeGreaterThan(0);
      for (const prefix of prefixes) {
        expect(modelOwnerOf(prefix, AGENT_DESCRIPTIONS)).toBe(name);
      }
    });

    it("holds a session that tells what happens in it, so that it can play a step", () => {
      expect(agent.sessions?.status ?? null).not.toBeNull();
      expect(agent.sessions?.commandDoor ?? null).not.toBeNull();
      expect(agent.sessions?.steps.locksFolder).toBe(true);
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

    it("gives no event a name another agent gives to a different one", () => {
      const own = new Map(namesIn(agent));
      const clashes = bed.module
        .get(AgentProviderService, { strict: false })
        .all()
        .flatMap(namesIn)
        .filter(([said, event]) => (own.get(said) ?? event) !== event);

      expect(clashes).toEqual([]);
    });

    it("calls a skill with one sign, and answers the skills of a folder", async () => {
      const skills = agent.sessions?.skills ?? null;
      const listed =
        skills?.source.from === "agent"
          ? await skills.source.list("/code/platform")
          : [];

      expect(skills?.sign ?? "/").toMatch(/^[^\s\w]$/u);
      expect(listed).not.toBeNull();
    });

    it("answers whether it is installed without starting a session", async () => {
      await expect(agent.find()).resolves.not.toMatchObject({ path: "" });
    });
  },
);

describe("the agent of the runs kept before a run named one", () => {
  it("is Claude Code, the only agent there was", () => {
    expect(AGENT_BEFORE_NAMES).toBe("claude");
  });
});

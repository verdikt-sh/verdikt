import { expect, it } from "vitest";

import { defaultAgentAmong } from "./default-agent.js";

const CLAUDE = { id: "claude", isMissing: false };
const CODEX = { id: "codex", isMissing: false };
const GROK = { id: "grok", isMissing: false };

it("takes the first agent of the list when nobody chose", () => {
  expect(defaultAgentAmong([CLAUDE, CODEX, GROK], null)).toBe("claude");
  expect(
    defaultAgentAmong([{ ...CLAUDE, isMissing: true }, CODEX, GROK], null),
  ).toBe("codex");
});

it("takes the agent the person chose", () => {
  expect(defaultAgentAmong([CLAUDE, CODEX, GROK], "grok")).toBe("grok");
});

it("goes back to the first one found when the chosen agent is gone", () => {
  expect(
    defaultAgentAmong([CLAUDE, CODEX, { ...GROK, isMissing: true }], "grok"),
  ).toBe("claude");
  expect(defaultAgentAmong([CLAUDE, CODEX], "later")).toBe("claude");
});

it("has nobody when no agent is on the device", () => {
  expect(
    defaultAgentAmong([{ ...CLAUDE, isMissing: true }], "claude"),
  ).toBeNull();
});

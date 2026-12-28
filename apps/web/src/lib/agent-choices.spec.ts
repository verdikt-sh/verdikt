import { describe, expect, it } from "vitest";

import { preferencesShowing } from "~/__tests__/server-state";
import { choiceSettingOf, keptChoiceOf } from "~/lib/agent-choices";

const CLAUDE = { id: "claude", startsByDefault: true };

const OTHER = { id: "codex", startsByDefault: false };

const PREFERENCES = preferencesShowing(null);

const CODEX = {
  model: "gpt-5",
  effort: null,
  permissionMode: "ask",
  fastMode: false,
} as const;

describe("keptChoiceOf", () => {
  it("reads the choices of Claude Code in the plain preferences", () => {
    expect(keptChoiceOf(PREFERENCES, CLAUDE)).toMatchObject({
      model: PREFERENCES.model,
      effort: PREFERENCES.effort,
    });
  });

  it("starts another agent on its own defaults, never on the model or the effort of Claude Code", () => {
    expect(
      keptChoiceOf({ ...PREFERENCES, model: "opus", effort: "low" }, OTHER),
    ).toEqual({
      model: "default",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });
  });
});

describe("choiceSettingOf", () => {
  it("saves a choice of Claude Code in its plain preference", () => {
    const change = { name: "model", value: "opus" } as const;

    expect(choiceSettingOf(PREFERENCES, { agent: CLAUDE, change })).toEqual(
      change,
    );
  });

  it("changes one choice of an agent and keeps the others", () => {
    expect(
      choiceSettingOf(
        { ...PREFERENCES, agentChoices: { codex: CODEX } },
        { agent: OTHER, change: { name: "effort", value: "max" } },
      ),
    ).toEqual({
      name: "agentChoices",
      value: { codex: { ...CODEX, effort: "max" } },
    });
  });
});

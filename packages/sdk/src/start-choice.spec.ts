import { describe, expect, it } from "vitest";

import { effortSchema } from "./preference.contract.js";
import {
  EFFORTS,
  effortUsedOf,
  startChoiceFrom,
  type StartModel,
  type StartModels,
  type StartPreferences,
} from "./start-choice.js";

const SONNET: StartModel = {
  value: "claude-sonnet-4-6",
  resolvedModel: null,
  effortLevels: ["medium", "high"],
  supportsFastMode: false,
  disabled: false,
};
const OPUS: StartModel = {
  ...SONNET,
  value: "opus",
  resolvedModel: "claude-opus-5-5",
  supportsFastMode: true,
};
const HAIKU: StartModel = { ...SONNET, value: "haiku", effortLevels: [] };
const LISTED: StartModels = {
  models: [OPUS, SONNET, HAIKU],
  source: "claude-code",
};
const KEPT: StartPreferences = {
  model: "opus",
  effort: "max",
  permissionMode: "ask",
  fastMode: true,
};

it("orders every effort the preferences keep", () => {
  expect(EFFORTS).toEqual(effortSchema.options);
});

describe("effortUsedOf", () => {
  it.each([
    { effort: "high", used: "high" },
    { effort: "max", used: "high" },
    { effort: "low", used: "medium" },
  ] as const)(
    "uses $used for a kept $effort on a model with Medium and High",
    ({ effort, used }) => {
      expect(effortUsedOf(effort, SONNET)).toBe(used);
    },
  );

  it("keeps the preference for a model with no levels, or no row", () => {
    expect(effortUsedOf("max", HAIKU)).toBe("max");
    expect(effortUsedOf("xhigh", null)).toBe("xhigh");
  });
});

describe("startChoiceFrom", () => {
  it.each(["opus", "opus[1m]", "claude-opus-5-5"])(
    "keeps %s and the permission mode, with the effort and the fast mode its row takes",
    (model) => {
      expect(startChoiceFrom({ ...KEPT, model }, LISTED)).toEqual({
        model,
        effort: "high",
        permissionMode: "ask",
        fastMode: true,
        offered: true,
      });
    },
  );

  it("drops the fast mode of a model that has none", () => {
    expect(
      startChoiceFrom({ ...KEPT, model: SONNET.value }, LISTED).fastMode,
    ).toBe(false);
  });

  it("tells a model Claude Code does not list, and refuses none before it gave a list", () => {
    const kept = { ...KEPT, model: "claude-opus-4-1" };

    expect(startChoiceFrom(kept, LISTED).offered).toBe(false);
    expect(
      startChoiceFrom(kept, { ...LISTED, source: "aliases" }).offered,
    ).toBe(true);
    expect(startChoiceFrom(kept, null)).toEqual({
      ...kept,
      fastMode: false,
      offered: true,
    });
  });
});

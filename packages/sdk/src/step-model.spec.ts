import { expect, it } from "vitest";

import {
  modelOwnerOf,
  type PlayedWith,
  stepModelOf,
  type WrittenChoice,
} from "./step-model.js";

const AGENTS = [
  { id: "claude", modelPrefixes: ["claude-", "opus", "sonnet"] },
  { id: "codex", modelPrefixes: ["gpt-"] },
];

const NOTHING: WrittenChoice = { agent: null, model: null };

const WITH_CLAUDE: PlayedWith = {
  agent: "claude",
  model: "sonnet",
  flowModel: null,
};

const WITH_CODEX: PlayedWith = {
  agent: "codex",
  model: "gpt-5.5",
  flowModel: null,
};

function read(step: Partial<WrittenChoice>, played: PlayedWith) {
  return stepModelOf({ ...NOTHING, ...step }, { played, agents: AGENTS });
}

it("knows whose model a name is, whatever its case, and says when nobody has it", () => {
  expect(modelOwnerOf("Opus[1m]", AGENTS)).toBe("claude");
  expect(modelOwnerOf("gpt-5.5", AGENTS)).toBe("codex");
  expect(modelOwnerOf("my-model", AGENTS)).toBeNull();
});

it("plays a step that names nothing with the model of the launch", () => {
  expect(read({}, WITH_CODEX)).toEqual({ model: "gpt-5.5", leftOut: null });
});

it("leaves out a model of another agent, and says which", () => {
  expect(read({ model: "opus" }, WITH_CODEX)).toEqual({
    model: "gpt-5.5",
    leftOut: "opus",
  });
  expect(read({}, { ...WITH_CODEX, flowModel: "opus" })).toEqual({
    model: "gpt-5.5",
    leftOut: "opus",
  });
});

it("keeps a model no agent is known to have", () => {
  expect(read({ model: "my-model" }, WITH_CODEX).model).toBe("my-model");
  expect(read({ model: "my-model" }, WITH_CLAUDE).model).toBe("my-model");
});

it("keeps the model a step gives beside its agent, whoever has it", () => {
  expect(read({ agent: "codex", model: "opus" }, WITH_CLAUDE)).toEqual({
    model: "opus",
    leftOut: null,
  });
});

it("gives a named agent the model of the flow only when it has it", () => {
  const flow = { ...WITH_CLAUDE, flowModel: "gpt-5.5" };
  expect(read({ agent: "codex" }, flow)).toEqual({
    model: "gpt-5.5",
    leftOut: null,
  });
  expect(read({ agent: "codex" }, { ...flow, flowModel: "opus" })).toEqual({
    model: "default",
    leftOut: null,
  });
  expect(read({}, { ...flow, flowModel: "opus" }).model).toBe("opus");
});

it("never gives the agent that plays a model the launch chose for another", () => {
  expect(read({}, { ...WITH_CLAUDE, model: "gpt-5.5" }).model).toBe("default");
  expect(read({}, { ...WITH_CODEX, model: "opus" }).model).toBe("default");
});

it("never gives a named agent the model the launch chose for another", () => {
  expect(read({ agent: "claude" }, WITH_CODEX).model).toBe("default");
});

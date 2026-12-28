import type {
  GrokHook,
  GrokListedModel,
  GrokSkill,
} from "@repo/core/modules/grok/adapters/grok/grok.port";
import {
  answerIdSchema,
  initializeAnswerSchema,
  inspectedSchema,
} from "@repo/core/modules/grok/adapters/grok/grok.schema";

const PLUGIN_NAME = "verdikt";

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function answerIdIn(line: string): number | null {
  const read = answerIdSchema.safeParse(parsed(line));
  return read.success ? read.data.id : null;
}

export function listedModelsIn(line: string): GrokListedModel[] | null {
  const read = initializeAnswerSchema.safeParse(parsed(line));
  if (!read.success) {
    return null;
  }
  const { _meta: about } = read.data.result;
  return about.modelState.availableModels.map(
    ({ modelId, name, description, _meta: { reasoningEfforts } }) => ({
      id: modelId,
      name,
      description,
      efforts: reasoningEfforts.map(({ value }) => value),
    }),
  );
}

export function listedSkillsIn(text: string): GrokSkill[] | null {
  const read = inspectedSchema.safeParse(parsed(text));
  return read.success
    ? read.data.skills
        .filter(({ userInvocable }) => userInvocable)
        .map(({ name, invocableAs, description, source }) => ({
          name: invocableAs ?? name,
          description,
          source: source.type,
          file: source.path,
        }))
    : null;
}

export function pluginFilesOf(
  hooks: readonly GrokHook[],
): Readonly<Record<string, string>> {
  return {
    "plugin.json": JSON.stringify({ name: PLUGIN_NAME, version: "1.0.0" }),
    "hooks/hooks.json": JSON.stringify({
      hooks: Object.fromEntries(
        hooks.map(({ event, command, timeoutSeconds }) => [
          event,
          [{ hooks: [{ type: "command", command, timeout: timeoutSeconds }] }],
        ]),
      ),
    }),
  };
}

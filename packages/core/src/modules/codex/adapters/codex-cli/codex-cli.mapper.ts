import type {
  CodexHook,
  CodexHookTrust,
  CodexInstructions,
  CodexListedModel,
  CodexSkill,
} from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.port";
import {
  answerIdSchema,
  bundledModelsSchema,
  configAnswerSchema,
  hooksListAnswerSchema,
  skillsAnswerSchema,
} from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.schema";

const LISTED = "list";

const FROM_THE_COMMAND_LINE = "sessionFlags";

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function listedModelsIn(text: string): CodexListedModel[] | null {
  const read = bundledModelsSchema.safeParse(parsed(text));
  return read.success
    ? read.data.models
        .filter(({ visibility }) => visibility === LISTED)
        .map((model) => ({
          slug: model.slug,
          displayName: model.display_name,
          description: model.description,
          efforts: model.supported_reasoning_levels.map(({ effort }) => effort),
        }))
    : null;
}

export function answerIdIn(line: string): number | null {
  const read = answerIdSchema.safeParse(parsed(line));
  return read.success ? read.data.id : null;
}

export function hookTrustIn(
  line: string,
  hooks: readonly CodexHook[],
): CodexHookTrust[] | null {
  const read = hooksListAnswerSchema.safeParse(parsed(line));
  if (!read.success) {
    return null;
  }
  const commands = new Set(hooks.map(({ command }) => command));
  const trusted = read.data.result.data
    .flatMap((folder) => folder.hooks)
    .filter(
      ({ command, source }) =>
        source === FROM_THE_COMMAND_LINE &&
        command !== null &&
        commands.has(command),
    )
    .map(({ key, currentHash }) => ({ key, hash: currentHash }));
  return trusted.length === hooks.length ? trusted : null;
}

export function listedSkillsIn(line: string): CodexSkill[] | null {
  const read = skillsAnswerSchema.safeParse(parsed(line));
  return read.success
    ? read.data.result.data
        .flatMap((folder) => folder.skills)
        .filter(({ enabled }) => enabled)
        .map(({ name, description, scope, path }) => ({
          name,
          description,
          scope,
          file: path,
        }))
    : null;
}

export function instructionsIn(line: string): CodexInstructions | null {
  const read = configAnswerSchema.safeParse(parsed(line));
  return read.success
    ? { text: read.data.result.config.developer_instructions ?? null }
    : null;
}

export function hookArgumentsOf(hooks: readonly CodexHook[]): string[] {
  return hooks.flatMap(({ event, command, timeoutSeconds }) => [
    "-c",
    `hooks.${event}=[{hooks=[{type="command",command=${JSON.stringify(command)},timeout=${String(timeoutSeconds)}}]}]`,
  ]);
}

export function trustArgumentsOf(trust: readonly CodexHookTrust[]): string[] {
  const table = trust
    .map(
      ({ key, hash }) =>
        `${JSON.stringify(key)}={trusted_hash=${JSON.stringify(hash)}}`,
    )
    .join(",");
  return ["-c", `hooks.state={${table}}`];
}

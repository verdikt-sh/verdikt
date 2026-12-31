import type {
  CodexHook,
  CodexHookTrust,
  CodexSettings,
  CodexListedModel,
  CodexSkill,
} from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.port";
import {
  accountAnswerSchema,
  answerIdSchema,
  bundledModelsSchema,
  configAnswerSchema,
  hooksListAnswerSchema,
  type ShellEnvironmentAnswer,
  skillsAnswerSchema,
} from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.schema";
import type { CodexShellEnvironment } from "@repo/core/modules/codex/domain/codex-agent/codex-shell-environment.types";

const LISTED = "list";

const EVERY_VARIABLE = "all";

const OPENAI = "openai";

const OPENAI_ADDRESSES: ReadonlySet<string> = new Set([
  "https://chatgpt.com/backend-api",
  "https://api.openai.com/v1",
]);

const FROM_THE_COMMAND_LINE = "sessionFlags";

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isOwnAddress(address: string | null): boolean {
  return address !== null && !OPENAI_ADDRESSES.has(address.replace(/\/$/u, ""));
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
          tiers: model.service_tiers.map(({ id }) => id),
          defaultTier: model.default_service_tier,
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

function shellEnvironmentOf(
  policy: ShellEnvironmentAnswer,
): CodexShellEnvironment {
  if (policy === null) {
    return { narrows: false, path: null, includeOnly: [] };
  }
  const { inherit, exclude, include_only: includeOnly, set } = policy;
  const path = set.PATH ?? null;
  return {
    narrows:
      (inherit ?? EVERY_VARIABLE) !== EVERY_VARIABLE ||
      exclude.length > 0 ||
      includeOnly.length > 0 ||
      path !== null,
    path,
    includeOnly,
  };
}

export function settingsIn(line: string): CodexSettings | null {
  const read = configAnswerSchema.safeParse(parsed(line));
  if (!read.success) {
    return null;
  }
  const { config } = read.data.result;
  return {
    instructions: config.developer_instructions ?? null,
    model: config.model,
    serviceTier: config.service_tier,
    sandboxMode: config.sandbox_mode,
    permissionProfile: config.default_permissions,
    writableRoots: config.sandbox_workspace_write?.writable_roots ?? [],
    networkAccess: config.sandbox_workspace_write?.network_access ?? false,
    ownServer:
      (config.model_provider ?? OPENAI) !== OPENAI ||
      isOwnAddress(config.openai_base_url) ||
      isOwnAddress(config.chatgpt_base_url),
    credentialStore: config.cli_auth_credentials_store,
    shellEnvironment: shellEnvironmentOf(config.shell_environment_policy),
    foldersKnown: Object.entries(config.projects)
      .filter(([, { trust_level: level }]) => level !== null)
      .map(([folder]) => folder),
  };
}

export function needsSignIn(line: string): boolean | null {
  const read = accountAnswerSchema.safeParse(parsed(line));
  return read.success ? read.data.result.requiresOpenaiAuth : null;
}

export function hookArgumentsOf(hooks: readonly CodexHook[]): string[] {
  return hooks.flatMap(({ event, matcher, command, timeoutSeconds }) => [
    "-c",
    `hooks.${event}=[{${matcher === null ? "" : `matcher=${JSON.stringify(matcher)},`}hooks=[{type="command",command=${JSON.stringify(command)},timeout=${String(timeoutSeconds)}}]}]`,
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

export function tierArgumentsOf(tier: string): string[] {
  return ["-c", `service_tier=${JSON.stringify(tier)}`];
}

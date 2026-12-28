import type { CodexPrintRequest } from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.port";

const LEFT_OUT_FEATURES = [
  "hooks",
  "plugins",
  "apps",
  "shell_tool",
  "unified_exec",
  "multi_agent",
  "goals",
  "image_generation",
  "view_image",
];

const LEFT_OUT_OPTIONS = [
  'web_search="disabled"',
  "skills.include_instructions=false",
  "skills.bundled.enabled=false",
  "project_doc_max_bytes=0",
  "include_permissions_instructions=false",
  "include_environment_context=false",
  "include_apps_instructions=false",
  "include_collaboration_mode_instructions=false",
];

const FROM_STDIN = "-";

export function printArgumentsOf({
  model,
  system,
  credentialStore,
}: Pick<CodexPrintRequest, "credentialStore" | "model" | "system">): string[] {
  const options = [
    'model_reasoning_effort="low"',
    `instructions=${JSON.stringify(system)}`,
    ...(credentialStore === null
      ? []
      : [`cli_auth_credentials_store=${JSON.stringify(credentialStore)}`]),
    ...LEFT_OUT_FEATURES.map((feature) => `features.${feature}=false`),
    ...LEFT_OUT_OPTIONS,
  ];
  return [
    "exec",
    "--ephemeral",
    "--ignore-user-config",
    "--ignore-rules",
    "--skip-git-repo-check",
    "-s",
    "read-only",
    ...(model === null ? [] : ["-m", model]),
    ...options.flatMap((option) => ["-c", option]),
    FROM_STDIN,
  ];
}

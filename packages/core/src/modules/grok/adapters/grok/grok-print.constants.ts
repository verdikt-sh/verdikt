export const PRINT_ARGS: readonly string[] = [
  "--max-turns",
  "1",
  "--no-memory",
  "--no-subagents",
  "--no-plan",
  "--disable-web-search",
  "--permission-mode",
  "dontAsk",
  "--sandbox",
  "read-only",
  "--no-auto-update",
  "--tools",
  "UpdateGoal",
  "--output-format",
  "json",
  "--single",
  "-",
];

const COMPATIBLE_SETTINGS = ["SKILLS", "RULES", "AGENTS", "MCPS", "HOOKS"];

export const PRINT_ENV: Readonly<Record<string, string>> = {
  GROK_CONFIG: JSON.stringify({ models: { default_reasoning_effort: "low" } }),
  GROK_MEMORY: "0",
  GROK_MANAGED_MCPS_ENABLED: "false",
  ...Object.fromEntries(
    ["CLAUDE", "CURSOR"].flatMap((other) =>
      COMPATIBLE_SETTINGS.map((kind) => [
        `GROK_${other}_${kind}_ENABLED`,
        "false",
      ]),
    ),
  ),
};

export const TRUST_EVERY_FOLDER: Readonly<Record<string, string>> = {
  GROK_FOLDER_TRUST: "0",
};

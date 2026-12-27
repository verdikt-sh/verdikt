export const OUTSIDE_SIGN_INS: Readonly<Record<string, string>> = {
  ANTHROPIC_API_KEY: "",
  ANTHROPIC_AUTH_TOKEN: "",
  ANTHROPIC_BASE_URL: "",
  ANTHROPIC_CONFIG_DIR: "",
  ANTHROPIC_CUSTOM_HEADERS: "",
  ANTHROPIC_FEDERATION_RULE_ID: "",
  ANTHROPIC_ORGANIZATION_ID: "",
  ANTHROPIC_PROFILE: "",
  CLAUDE_CODE_OAUTH_REFRESH_TOKEN: "",
  CLAUDE_CODE_OAUTH_TOKEN: "",
  CLAUDE_CODE_USE_ANTHROPIC_AWS: "",
  CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD: "",
  CLAUDE_CODE_USE_BEDROCK: "",
  CLAUDE_CODE_USE_FOUNDRY: "",
  CLAUDE_CODE_USE_MANTLE: "",
  CLAUDE_CODE_USE_VERTEX: "",
};

export function signInSettingsOf(
  env: Readonly<Record<string, string>>,
): Record<string, unknown> {
  const blanked = Object.entries(env).filter(
    ([name, value]) => value === "" && Object.hasOwn(OUTSIDE_SIGN_INS, name),
  );
  return blanked.length === 0
    ? {}
    : { apiKeyHelper: "", env: Object.fromEntries(blanked) };
}

export const OUTSIDE_SIGN_INS: Readonly<Record<string, string>> = {
  CODEX_ACCESS_TOKEN: "",
  CODEX_API_KEY: "",
};

export const WORKLOAD_IDENTITY_MARKS = [
  "OPENAI_FEDERATION_RULE_ID",
  "OPENAI_IDENTITY_TOKEN_FILE",
  "OPENAI_IDENTITY_TOKEN_SOURCE",
  "OPENAI_SPIFFE_AUDIENCE",
  "OPENAI_SPIFFE_ID",
] as const;

export function accountEnvironment({
  folder,
  own,
}: {
  folder: string;
  own: boolean;
}): Record<string, string> {
  return own ? {} : { CODEX_HOME: folder, ...OUTSIDE_SIGN_INS };
}

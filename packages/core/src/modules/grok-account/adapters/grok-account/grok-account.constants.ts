export const OUTSIDE_SIGN_INS: Readonly<Record<string, string>> = {
  CURSOR_API_KEY: "",
  CURSOR_AUTH_TOKEN: "",
  GROK_AUTH: "",
  GROK_AUTH_PATH: "",
  GROK_AUTH_PROVIDER_COMMAND: "",
  GROK_CODE_XAI_API_KEY: "",
  GROK_DEPLOYMENT_KEY: "",
  XAI_API_KEY: "",
};

export const SIGN_IN_ENV: Readonly<Record<string, string>> = {
  GROK_LOGIN_DEVICE_FLOW: "false",
};

export function accountEnvironment({
  folder,
  own,
}: {
  folder: string;
  own: boolean;
}): Record<string, string> {
  return own ? {} : { GROK_HOME: folder, ...OUTSIDE_SIGN_INS };
}

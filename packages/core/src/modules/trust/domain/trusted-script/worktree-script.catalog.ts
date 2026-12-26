export const LAUNCH_SCRIPT_PATH = ".verdikt/launch.sh";

const NAMES: ReadonlyMap<string, string> = new Map([
  [LAUNCH_SCRIPT_PATH, "launch"],
  [".verdikt/teardown.sh", "teardown"],
]);

export function trustedNameOf(script: string): string {
  return NAMES.get(script) ?? script;
}

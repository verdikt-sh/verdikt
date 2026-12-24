const BARE_COMMAND = /^\/\S+$/u;

export function isBareCommand(text: string): boolean {
  return BARE_COMMAND.test(text.trim());
}

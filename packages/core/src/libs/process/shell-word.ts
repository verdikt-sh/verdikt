const PLAIN = /^[\w@%+=:,./-]+$/u;

export function shellWord(value: string): string {
  return PLAIN.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
}

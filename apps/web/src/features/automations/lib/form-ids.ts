export type FormIds = ReturnType<typeof idsOf>;

export function idsOf(own: string) {
  return {
    name: `${own}-name`,
    tool: `${own}-tool`,
    people: `${own}-people`,
    cron: `${own}-cron`,
    flow: `${own}-flow`,
    repo: `${own}-repo`,
    valueOf: (input: string): string => `${own}-tool-input-${input}`,
    inputOf: (input: string): string => `${own}-input-${input}`,
  };
}

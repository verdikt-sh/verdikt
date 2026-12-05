export interface AgentCommandPlace {
  executable: string;
  script: string;
}

function shellQuoted(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

export function agentCommandOf({
  executable,
  script,
}: AgentCommandPlace): string {
  return [
    "#!/bin/sh",
    `ELECTRON_RUN_AS_NODE=1 exec ${shellQuoted(executable)} ${shellQuoted(script)} "$@"`,
    "",
  ].join("\n");
}

import { spawn } from "node:child_process";

export type SideBySideOptions = {
  env: NodeJS.ProcessEnv;
  limit: number;
  print: (output: string) => void;
};

function run(
  command: string,
  { env, print }: SideBySideOptions,
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, {
      shell: true,
      stdio: ["ignore", "pipe", "pipe"],
      env,
    });
    const output: Buffer[] = [];
    for (const stream of [child.stdout, child.stderr]) {
      stream.on("data", (chunk: Buffer) => output.push(chunk));
    }
    child.on("error", reject);
    child.on("close", (status) => {
      print(Buffer.concat(output).toString());
      resolve(status === 0);
    });
  });
}

export async function runSideBySide(
  commands: readonly string[],
  options: SideBySideOptions,
): Promise<string[]> {
  const waiting = [...commands];
  const failed = new Set<string>();
  const work = async (): Promise<void> => {
    for (
      let command = waiting.shift();
      command !== undefined;
      command = waiting.shift()
    ) {
      if (!(await run(command, options))) failed.add(command);
    }
  };
  await Promise.all(Array.from({ length: options.limit }, work));
  return commands.filter((command) => failed.has(command));
}

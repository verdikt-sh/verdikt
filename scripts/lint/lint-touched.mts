import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, resolve } from "node:path";

import { GENERATED, writeLogMessages } from "./generate-log-messages.mts";
import { checksFor } from "./lint-staged.config.mts";

const NAME = "lint-touched";

function gitFiles(args: string[]): string[] {
  return execFileSync("git", [...args, "-z"], { encoding: "utf8" })
    .split("\0")
    .filter((path) => path !== "");
}

if (writeLogMessages())
  console.log(`${NAME}: ${GENERATED} written again, commit it`);

const touched = [
  ...new Set([
    ...gitFiles(["diff", "--name-only", "--cached", "--diff-filter=ACMR"]),
    ...gitFiles(["ls-files", "--modified", "--others", "--exclude-standard"]),
  ]),
]
  .filter((path) => existsSync(path))
  .toSorted();

if (touched.length === 0) {
  console.log(`${NAME}: no staged, modified or untracked file`);
} else {
  console.log(
    `${NAME}: formatting and linting ${touched.length} staged, modified or untracked file(s), as the pre-commit hook will`,
  );
  const env = {
    ...process.env,
    PATH: [resolve("node_modules", ".bin"), process.env.PATH].join(delimiter),
  };
  for (const command of checksFor(touched)) {
    const run = spawnSync(command, { shell: true, stdio: "inherit", env });
    if (run.status !== 0) process.exitCode = 1;
  }
}

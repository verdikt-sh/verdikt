import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { runSideBySide } from "./side-by-side.mts";

async function run(commands: string[], limit: number) {
  const printed: string[] = [];
  const failed = await runSideBySide(commands, {
    env: process.env,
    limit,
    print: (output) => printed.push(output),
  });
  return { printed, failed };
}

describe("runSideBySide", () => {
  let folder: string;

  before(() => {
    folder = mkdtempSync(join(tmpdir(), "side-by-side-"));
  });

  after(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  function script(name: string, source: string): string {
    const file = join(folder, `${name}.mjs`);
    writeFileSync(
      file,
      `import { existsSync, writeFileSync } from "node:fs";
const here = (name) => ${JSON.stringify(`${folder}/`)} + name;
const mark = (name) => writeFileSync(here(name), "");
const until = async (name) => {
  while (!existsSync(here(name))) await new Promise((done) => setTimeout(done, 5));
};
${source}`,
    );
    return `"${process.execPath}" "${file}"`;
  }

  test("runs the commands at once, and prints each one's output in one piece", async () => {
    const first = script(
      "first",
      `console.log("first 1"); mark("first-began"); await until("second-ended"); console.error("first 2");`,
    );
    const second = script(
      "second",
      `await until("first-began"); console.log("second 1"); console.log("second 2"); mark("second-ended");`,
    );

    const { printed, failed } = await run([first, second], 2);

    assert.deepEqual(failed, []);
    assert.deepEqual(printed.toSorted(), [
      "first 1\nfirst 2\n",
      "second 1\nsecond 2\n",
    ]);
  });

  test("names every command that failed, and still runs the others", async () => {
    const wrong = script(
      "wrong",
      `console.error("wrong"); process.exitCode = 3;`,
    );
    const killed = script("killed", `process.kill(process.pid, "SIGKILL");`);
    const right = script("right", `console.log("right");`);

    const { printed, failed } = await run(
      [wrong, "no-such-command-anywhere", killed, right],
      1,
    );

    assert.deepEqual(failed, [wrong, "no-such-command-anywhere", killed]);
    assert.ok(printed.includes("wrong\n"));
    assert.ok(printed.includes("right\n"));
  });

  test("never runs more than the limit at once", async () => {
    const commands = ["a", "b", "c"].map((name) =>
      script(
        name,
        `if (existsSync(here("busy"))) process.exitCode = 1;
mark("busy");
await new Promise((done) => setTimeout(done, 20));
(await import("node:fs")).rmSync(here("busy"));`,
      ),
    );

    assert.deepEqual((await run(commands, 1)).failed, []);
    assert.equal(existsSync(join(folder, "busy")), false);
  });
});

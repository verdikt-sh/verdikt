import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import type { CommandLauncherTarget } from "@repo/core/modules/command-install/domain/command-launcher/command-launcher.types";
import { CommandLauncherDomainService } from "@repo/core/modules/command-install/domain/services/command-launcher/command-launcher.domain-service";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const run = promisify(execFile);
const EXECUTABLE = 0o755;
const launchers = new CommandLauncherDomainService();
const TARGET: CommandLauncherTarget = {
  name: "verdikt-beta",
  executable: "/Applications/Verdikt.app/Contents/MacOS/Verdikt",
  client: "/Applications/Verdikt.app/Contents/Resources/app.asar/verdikt.cjs",
  dataFolder: "/Users/ada/Library/Application Support/Verdikt",
  opens: true,
};

describe("CommandLauncherDomainService", () => {
  it("knows its own launcher, and one that starts another copy of the app", () => {
    const text = launchers.scriptOf(TARGET);
    const elsewhere = { ...TARGET, executable: "/tmp/Verdikt" };

    expect(launchers.stateOf({ kind: "text", text }, TARGET)).toBe("installed");
    expect(launchers.stateOf({ kind: "text", text }, elsewhere)).toBe("moved");
    expect(launchers.stateOf({ kind: "text", text }, null)).toBe("moved");
  });

  it("takes anything else for another program", () => {
    expect(launchers.stateOf(null, TARGET)).toBe("absent");
    expect(launchers.stateOf({ kind: "other" }, TARGET)).toBe("in-the-way");
    expect(
      launchers.stateOf(
        {
          kind: "text",
          text: "#!/bin/sh\necho '# verdikt-command-launcher'\n",
        },
        TARGET,
      ),
    ).toBe("in-the-way");
  });

  it("gives the line that puts the folder on the PATH of the user's shell", () => {
    const place = { folder: "/Users/ada/.local/bin", home: "/Users/ada" };

    expect(launchers.pathLineOf({ ...place, shell: "/bin/zsh" })).toBe(
      'export PATH="$HOME/.local/bin:$PATH"',
    );
    expect(
      launchers.pathLineOf({ ...place, shell: "/opt/homebrew/bin/fish" }),
    ).toBe("fish_add_path '/Users/ada/.local/bin'");
  });

  describe("its script", () => {
    let folder: string;

    beforeEach(async () => {
      folder = await mkdtemp(join(tmpdir(), "verdikt-launcher-"));
    });

    afterEach(async () => {
      await rm(folder, { recursive: true, force: true });
    });

    async function script(name: string, text: string): Promise<string> {
      const file = join(folder, name);
      await writeFile(file, text);
      await chmod(file, EXECUTABLE);
      return file;
    }

    it("starts the client with the words as they were typed", async () => {
      await mkdir(join(folder, "it's $HOME"));
      const executable = await script(
        "it's $HOME/app",
        '#!/bin/sh\nprintf "%s|" "$@" "$VERDIKT_COMMAND_HOME" "$VERDIKT_COMMAND_APP" "$VERDIKT_COMMAND_NAME" "$ELECTRON_RUN_AS_NODE"\n',
      );
      const launcher = await script(
        "verdikt",
        launchers.scriptOf({ ...TARGET, executable, client: "/client's.cjs" }),
      );

      const { stdout } = await run(launcher, ["task", "new", "a 'b' $c"]);

      expect(stdout.split("|")).toEqual([
        "/client's.cjs",
        "task",
        "new",
        "a 'b' $c",
        TARGET.dataFolder,
        executable,
        "verdikt-beta",
        "1",
        "",
      ]);
    });

    it("says where the app was once it is gone", async () => {
      const launcher = await script(
        "verdikt",
        launchers.scriptOf({ ...TARGET, executable: join(folder, "gone") }),
      );

      await expect(run(launcher, ["task"])).rejects.toMatchObject({
        code: 4,
        stderr: `Verdikt is no longer at ${join(folder, "gone")}. Open it, then repair the command in Settings, General.\n`,
      });
    });
  });
});

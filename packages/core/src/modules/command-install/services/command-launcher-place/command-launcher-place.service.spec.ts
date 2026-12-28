import { InMemoryCommandFolderAdapter } from "@repo/core/modules/command-install/adapters/command-folder/in-memory-command-folder.adapter";
import {
  CommandLauncherInTheWayException,
  CommandLauncherNotWrittenException,
  CommandLauncherUnavailableException,
} from "@repo/core/modules/command-install/domain/command-launcher/command-launcher.exceptions";
import { CommandLauncherDomainService } from "@repo/core/modules/command-install/domain/services/command-launcher/command-launcher.domain-service";
import { CommandLauncherPlaceService } from "@repo/core/modules/command-install/services/command-launcher-place/command-launcher-place.service";
import type { CoreEnvironmentVariables } from "@repo/core/modules/config/config.config";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import {
  FakeLoggerAdapter,
  FakeShellEnvironmentAdapter,
} from "@repo/core/test-utils/fake-adapters";
import { beforeEach, describe, expect, it } from "vitest";

const USER = "/home/fake/.local/bin";
const SHARED = "/usr/local/bin";
const APP: Partial<CoreEnvironmentVariables> = {
  VERDIKT_AGENT_COMMAND_EXECUTABLE: "/Applications/Verdikt.app/verdikt",
  VERDIKT_COMMAND_CLIENT: "/Applications/Verdikt.app/verdikt.cjs",
  VERDIKT_DB_PATH: "/home/fake/data/app.db",
  VERDIKT_APP_CHANNEL: "stable",
};

describe("CommandLauncherPlaceService", () => {
  let folders: InMemoryCommandFolderAdapter;

  beforeEach(() => {
    folders = new InMemoryCommandFolderAdapter();
  });

  function place(
    path: string,
    env: Partial<CoreEnvironmentVariables> = {},
  ): CommandLauncherPlaceService {
    const config = new CoreConfigService({
      ...APP,
      VERDIKT_SHELL_ENV: "read",
      ...env,
    });
    const shell = new FakeShellEnvironmentAdapter();
    shell.results.push({ ok: true, env: { PATH: path, SHELL: "/bin/zsh" } });
    return new CommandLauncherPlaceService(
      folders,
      new CommandLauncherDomainService(),
      new ShellEnvironmentService(
        shell,
        config,
        new LoggingService(new FakeLoggerAdapter()),
      ),
      config,
    );
  }

  it("installs in the user's folder when their PATH has it, then removes it", async () => {
    const launchers = place(`${SHARED}:${USER}/:/usr/bin`);
    await expect(launchers.find()).resolves.toMatchObject({
      name: "verdikt",
      state: "absent",
      file: `${USER}/verdikt`,
    });

    await expect(launchers.install()).resolves.toEqual({
      name: "verdikt",
      state: "installed",
      file: `${USER}/verdikt`,
      onPath: true,
      pathLine: null,
    });

    await expect(launchers.remove()).resolves.toMatchObject({
      state: "absent",
    });
    expect(folders.files.size).toBe(0);
  });

  it("installs in the shared folder when it needs no password", async () => {
    await expect(place(`${SHARED}:/usr/bin`).install()).resolves.toMatchObject({
      file: `${SHARED}/verdikt`,
      onPath: true,
    });
  });

  it("gives the line to add when no folder of the PATH will do", async () => {
    folders.readOnly.add(SHARED);

    await expect(place(`${SHARED}:/usr/bin`).install()).resolves.toEqual({
      name: "verdikt",
      state: "installed",
      file: `${USER}/verdikt`,
      onPath: false,
      pathLine: 'export PATH="$HOME/.local/bin:$PATH"',
    });
  });

  it("repairs the launcher of an app that moved, where it is", async () => {
    await place(`${SHARED}:/usr/bin`).install();
    const moved = place(`${USER}:${SHARED}`, {
      VERDIKT_AGENT_COMMAND_EXECUTABLE: "/elsewhere/verdikt",
    });

    await expect(moved.find()).resolves.toMatchObject({
      state: "moved",
      file: `${SHARED}/verdikt`,
    });
    await expect(moved.install()).resolves.toMatchObject({
      state: "installed",
      file: `${SHARED}/verdikt`,
    });
    expect([...folders.files.keys()]).toEqual([`${SHARED}/verdikt`]);
  });

  it.each(["install", "remove"] as const)(
    "does not %s over another program of this name",
    async (change) => {
      const theirs = { kind: "text", text: "#!/bin/sh\necho mine\n" } as const;
      folders.files.set("/opt/tools/verdikt", theirs);
      const launchers = place(`/opt/tools:${USER}`);

      await expect(launchers.find()).resolves.toMatchObject({
        state: "in-the-way",
        file: "/opt/tools/verdikt",
      });
      await expect(launchers[change]()).rejects.toThrow(
        CommandLauncherInTheWayException,
      );
      expect([...folders.files]).toEqual([["/opt/tools/verdikt", theirs]]);
    },
  );

  it("says when the folder refuses the change", async () => {
    folders.readOnly.add(USER);

    await expect(place(USER).install()).rejects.toThrow(
      CommandLauncherNotWrittenException,
    );
  });

  it("names the command after its channel, and keeps a build that is not shipped out of the shared folder", async () => {
    await expect(
      place(SHARED, { VERDIKT_APP_CHANNEL: "beta" }).find(),
    ).resolves.toMatchObject({ file: `${SHARED}/verdikt-beta` });
    await expect(
      place(SHARED, { VERDIKT_APP_CHANNEL: "test" }).find(),
    ).resolves.toMatchObject({ file: `${USER}/verdikt-test` });
    await expect(
      place(SHARED, { VERDIKT_APP_CHANNEL: "dev" }).find(),
    ).resolves.toMatchObject({ file: `${USER}/verdikt-dev` });
  });

  it("installs nothing when the app does not know its command", async () => {
    await expect(
      place(USER, { VERDIKT_COMMAND_CLIENT: undefined }).install(),
    ).rejects.toThrow(CommandLauncherUnavailableException);
  });
});

import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { FakeAgentPluginAdapter } from "@repo/core/modules/session/adapters/agent-plugin/fake-agent-plugin.adapter";
import { SessionPluginsService } from "@repo/core/modules/session/services/session-plugins/session-plugins.service";
import type { ShellReadResult } from "@repo/core/modules/shell-environment/adapters/shell-environment/shell-environment.port";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import {
  FakeLoggerAdapter,
  FakeShellEnvironmentAdapter,
} from "@repo/core/test-utils/fake-adapters";
import { describe, expect, it } from "vitest";

describe("SessionPluginsService", () => {
  it("gives a session the PATH of the user's shell, even while that shell is still being read", async () => {
    const shell = new FakeShellEnvironmentAdapter();
    const read = Promise.withResolvers<ShellReadResult>();
    shell.results.push(read.promise);
    const logging = new LoggingService(new FakeLoggerAdapter());
    const plugins = new SessionPluginsService(
      new FakeAgentPluginAdapter({
        folder: "/plugin",
        executable: "/verdikt",
        client: "/client.js",
      }),
      new ShellEnvironmentService(
        shell,
        new CoreConfigService({ VERDIKT_SHELL_ENV: "read" }),
        logging,
      ),
      logging,
    );

    const starting = plugins.commandPath();
    await new Promise((resolve) => setImmediate(resolve));
    read.resolve({ ok: true, env: { PATH: "/shell/bin" } });

    const path = (await starting)?.env.PATH?.split(":") ?? [];
    expect(path[0]).toMatch(/^\/plugin\//u);
    expect(path[1]).toBe("/shell/bin");
  });
});

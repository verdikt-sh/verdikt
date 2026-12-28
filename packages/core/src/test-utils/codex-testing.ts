import type { INestApplicationContext } from "@nestjs/common";
import { CODEX_PORT } from "@repo/core/modules/codex/adapters/codex/codex.port";
import { FakeCodexAdapter } from "@repo/core/modules/codex/adapters/codex/fake-codex.adapter";
import { COMMAND_MAILBOX_PORT } from "@repo/core/modules/session/adapters/command-mailbox/command-mailbox.port";
import { FakeCommandMailboxAdapter } from "@repo/core/modules/session/adapters/command-mailbox/fake-command-mailbox.adapter";
import { FakeShellEnvironmentAdapter } from "@repo/core/modules/shell-environment/adapters/shell-environment/fake-shell-environment.adapter";
import { SHELL_ENVIRONMENT_PORT } from "@repo/core/modules/shell-environment/adapters/shell-environment/shell-environment.port";

export const FAKE_CODEX = "/fake/bin/codex";

export function fakeCodexOf(app: INestApplicationContext): FakeCodexAdapter {
  const adapter = app.get<symbol, unknown>(CODEX_PORT, { strict: false });
  if (!(adapter instanceof FakeCodexAdapter)) {
    throw new TypeError("the app does not run FakeCodexAdapter");
  }
  return adapter;
}

export function fakeMailboxOf(
  app: INestApplicationContext,
): FakeCommandMailboxAdapter {
  const adapter = app.get<symbol, unknown>(COMMAND_MAILBOX_PORT, {
    strict: false,
  });
  if (!(adapter instanceof FakeCommandMailboxAdapter)) {
    throw new TypeError("the app does not run FakeCommandMailboxAdapter");
  }
  return adapter;
}

export function fakeShellOf(
  app: INestApplicationContext,
): FakeShellEnvironmentAdapter {
  const adapter = app.get<symbol, unknown>(SHELL_ENVIRONMENT_PORT, {
    strict: false,
  });
  if (!(adapter instanceof FakeShellEnvironmentAdapter)) {
    throw new TypeError("the app does not run FakeShellEnvironmentAdapter");
  }
  return adapter;
}

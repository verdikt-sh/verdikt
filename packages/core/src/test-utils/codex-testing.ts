import type { INestApplicationContext } from "@nestjs/common";
import { FakeClockAdapter } from "@repo/core/modules/clock/adapters/clock/fake-clock.adapter";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CODEX_CLI_PORT } from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.port";
import { FakeCodexCliAdapter } from "@repo/core/modules/codex/adapters/codex-cli/fake-codex-cli.adapter";
import { CODEX_PORT } from "@repo/core/modules/codex/adapters/codex/codex.port";
import { FakeCodexAdapter } from "@repo/core/modules/codex/adapters/codex/fake-codex.adapter";
import { FakeCodexTokenSourceAdapter } from "@repo/core/modules/codex/adapters/token-source/fake-codex-token-source.adapter";
import { CodexService } from "@repo/core/modules/codex/codex.service";
import { CodexSandboxDomainService } from "@repo/core/modules/codex/domain/services/codex-sandbox/codex-sandbox.domain-service";
import { CodexShellEnvironmentDomainService } from "@repo/core/modules/codex/domain/services/codex-shell-environment/codex-shell-environment.domain-service";
import { CodexSpeedDomainService } from "@repo/core/modules/codex/domain/services/codex-speed/codex-speed.domain-service";
import { CodexStartDomainService } from "@repo/core/modules/codex/domain/services/codex-start/codex-start.domain-service";
import { CodexConversationService } from "@repo/core/modules/codex/services/codex-conversation/codex-conversation.service";
import { CodexHomeService } from "@repo/core/modules/codex/services/codex-home/codex-home.service";
import { CodexInstallationService } from "@repo/core/modules/codex/services/codex-installation/codex-installation.service";
import { CodexLaunchService } from "@repo/core/modules/codex/services/codex-launch/codex-launch.service";
import { CodexPrintService } from "@repo/core/modules/codex/services/codex-print/codex-print.service";
import { CodexReportService } from "@repo/core/modules/codex/services/codex-report/codex-report.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { COMMAND_MAILBOX_PORT } from "@repo/core/modules/session/adapters/command-mailbox/command-mailbox.port";
import { FakeCommandMailboxAdapter } from "@repo/core/modules/session/adapters/command-mailbox/fake-command-mailbox.adapter";
import { FakeShellEnvironmentAdapter } from "@repo/core/modules/shell-environment/adapters/shell-environment/fake-shell-environment.adapter";
import { SHELL_ENVIRONMENT_PORT } from "@repo/core/modules/shell-environment/adapters/shell-environment/shell-environment.port";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export const FAKE_CODEX = "/fake/bin/codex";

export interface CodexBed {
  service: CodexService;
  conversation: CodexConversationService;
  cli: FakeCodexCliAdapter;
  clock: FakeClockAdapter;
  files: FakeCodexAdapter;
  shell: FakeShellEnvironmentAdapter;
}

export function shellOver(
  shell: FakeShellEnvironmentAdapter,
): ShellEnvironmentService {
  return new ShellEnvironmentService(
    shell,
    new CoreConfigService({ VERDIKT_SHELL_ENV: "skip" }),
    new LoggingService(new FakeLoggerAdapter()),
  );
}

export function codexBed(): CodexBed {
  const shell = new FakeShellEnvironmentAdapter();
  shell.runnables.add("/usr/bin/codex");
  const environment = shellOver(shell);
  const cli = new FakeCodexCliAdapter();
  const files = new FakeCodexAdapter();
  const home = new CodexHomeService(environment);
  const speeds = new CodexSpeedDomainService();
  const clock = new FakeClockAdapter();
  const conversation = new CodexConversationService(home);
  const logger = new LoggingService(new FakeLoggerAdapter());
  const installation = new CodexInstallationService(
    files,
    cli,
    environment,
    home,
    speeds,
  );
  return {
    service: new CodexService(
      files,
      new FakeCodexTokenSourceAdapter(),
      new CodexStartDomainService(),
      installation,
      new CodexLaunchService(
        new CodexSandboxDomainService(),
        new CodexShellEnvironmentDomainService(),
      ),
      speeds,
      new CodexReportService(),
      conversation,
      new CodexPrintService(cli, installation, logger),
      home,
      new ClockService(clock),
      logger,
    ),
    conversation,
    cli,
    clock,
    files,
    shell,
  };
}

export function fakeCodexOf(app: INestApplicationContext): FakeCodexAdapter {
  const adapter = app.get<symbol, unknown>(CODEX_PORT, { strict: false });
  if (!(adapter instanceof FakeCodexAdapter)) {
    throw new TypeError("the app does not run FakeCodexAdapter");
  }
  return adapter;
}

export function fakeCodexCliOf(
  app: INestApplicationContext,
): FakeCodexCliAdapter {
  const adapter = app.get<symbol, unknown>(CODEX_CLI_PORT, { strict: false });
  if (!(adapter instanceof FakeCodexCliAdapter)) {
    throw new TypeError("the app does not run FakeCodexCliAdapter");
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

import type { INestApplicationContext } from "@nestjs/common";
import { FakeGrokAdapter } from "@repo/core/modules/grok/adapters/grok/fake-grok.adapter";
import { GROK_PORT } from "@repo/core/modules/grok/adapters/grok/grok.port";
import { FakeGrokTokenSourceAdapter } from "@repo/core/modules/grok/adapters/token-source/fake-grok-token-source.adapter";
import { GrokStartDomainService } from "@repo/core/modules/grok/domain/services/grok-start/grok-start.domain-service";
import { GrokService } from "@repo/core/modules/grok/grok.service";
import { GrokConversationService } from "@repo/core/modules/grok/services/grok-conversation/grok-conversation.service";
import { GrokHomeService } from "@repo/core/modules/grok/services/grok-home/grok-home.service";
import { GrokInstallationService } from "@repo/core/modules/grok/services/grok-installation/grok-installation.service";
import { GrokLaunchService } from "@repo/core/modules/grok/services/grok-launch/grok-launch.service";
import { GrokPrintService } from "@repo/core/modules/grok/services/grok-print/grok-print.service";
import { GrokReportService } from "@repo/core/modules/grok/services/grok-report/grok-report.service";
import { GrokStepService } from "@repo/core/modules/grok/services/grok-step/grok-step.service";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { FakeShellEnvironmentAdapter } from "@repo/core/modules/shell-environment/adapters/shell-environment/fake-shell-environment.adapter";
import { shellOver } from "@repo/core/test-utils/codex-testing";

export interface GrokBed {
  service: GrokService;
  conversation: GrokConversationService;
  grok: FakeGrokAdapter;
  shell: FakeShellEnvironmentAdapter;
}

export function grokBed(): GrokBed {
  const shell = new FakeShellEnvironmentAdapter();
  shell.runnables.add("/usr/bin/grok");
  const environment = shellOver(shell);
  const grok = new FakeGrokAdapter();
  const home = new GrokHomeService(environment);
  const conversation = new GrokConversationService(home);
  const installation = new GrokInstallationService(grok, environment);
  const starts = new GrokStartDomainService();
  return {
    service: new GrokService(
      grok,
      new FakeGrokTokenSourceAdapter(),
      starts,
      home,
      installation,
      new GrokLaunchService(),
      new GrokReportService(),
      conversation,
      new GrokPrintService(grok, installation),
      new GrokStepService(grok, home, starts),
      new LoggingService(new FakeLoggerAdapter()),
    ),
    conversation,
    grok,
    shell,
  };
}

export function fakeGrokOf(app: INestApplicationContext): FakeGrokAdapter {
  const adapter = app.get<symbol, unknown>(GROK_PORT, { strict: false });
  if (!(adapter instanceof FakeGrokAdapter)) {
    throw new TypeError("the app does not run FakeGrokAdapter");
  }
  return adapter;
}

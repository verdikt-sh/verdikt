import { MessageChannel } from "node:worker_threads";

import type { TestingModule } from "@nestjs/testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/in-memory-database-dialect.adapter";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { InMemoryProcessRegistryAdapter } from "@repo/core/modules/process/adapters/process-registry/in-memory-process-registry.adapter";
import {
  PROCESS_REGISTRY_PORT,
  type RegisteredProcess,
} from "@repo/core/modules/process/adapters/process-registry/process-registry.port";
import { FakeProcessAdapter } from "@repo/core/modules/process/adapters/process/fake-process.adapter";
import { NodeProcessAdapter } from "@repo/core/modules/process/adapters/process/node-process.adapter";
import { PROCESS_PORT } from "@repo/core/modules/process/adapters/process/process.port";
import { FakeWatchdogAdapter } from "@repo/core/modules/process/adapters/watchdog/fake-watchdog.adapter";
import { WATCHDOG_PORT } from "@repo/core/modules/process/adapters/watchdog/watchdog.port";
import { CoreProcessModule } from "@repo/core/modules/process/process.module";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { ChannelPtyRuntimeAdapter } from "@repo/core/modules/pty/adapters/pty-runtime/channel-pty-runtime.adapter";
import { FakePtyRuntimeAdapter } from "@repo/core/modules/pty/adapters/pty-runtime/fake-pty-runtime.adapter";
import {
  PTY_PROCESS_LINK,
  type PtyProcessLinkPort,
} from "@repo/core/modules/pty/adapters/pty-runtime/pty-process-link.port";
import {
  PTY_RUNTIME_PORT,
  type PtyRuntimePort,
} from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import { FakePtyScreenAdapter } from "@repo/core/modules/pty/adapters/pty-screen/fake-pty-screen.adapter";
import { FakePtyAdapter } from "@repo/core/modules/pty/adapters/pty/fake-pty.adapter";
import { CorePtyModule } from "@repo/core/modules/pty/pty.module";
import { PtyService } from "@repo/core/modules/pty/pty.service";
import { PtyRunnerService } from "@repo/core/modules/pty/services/pty-runner/pty-runner.service";
import { FakeShellEnvironmentAdapter } from "@repo/core/modules/shell-environment/adapters/shell-environment/fake-shell-environment.adapter";
import {
  SHELL_ENVIRONMENT_PORT,
  type ShellReadResult,
} from "@repo/core/modules/shell-environment/adapters/shell-environment/shell-environment.port";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { hostPlatform } from "@repo/core/test-utils/platform-testing";

export const PROCESS_TEST_CWD = "/work/tree";

export interface ProcessTestBed {
  module: TestingModule;
  logger: FakeLoggerAdapter;
  port: FakeProcessAdapter;
  registry: InMemoryProcessRegistryAdapter;
  watchdog: FakeWatchdogAdapter;
  shell: FakeShellEnvironmentAdapter;
  ptys: FakePtyAdapter;
  service: ProcessService;
  ptyService: PtyService;
  startPtyProcess: () => { stop(): void };
}

export interface ProcessTestBedOptions {
  saved: InMemoryProcessRegistryAdapter["state"];
  prepare: (fake: FakeProcessAdapter) => void;
  shellReads: Promise<ShellReadResult>[] | null;
  ptyProcess?: boolean;
}

export interface RealProcessBed {
  module: TestingModule;
  logger: FakeLoggerAdapter;
  service: ProcessService;
  close: () => Promise<void>;
}

export function leftover(
  pid: number,
  members: number[] = [],
): RegisteredProcess {
  return {
    id: `old-${String(pid)}`,
    owner: { kind: "session", id: "old" },
    cwd: PROCESS_TEST_CWD,
    tree: {
      root: { pid, startedAtSeconds: 1500 },
      members: members.map((member) => ({
        pid: member,
        startedAtSeconds: 1500,
      })),
    },
  };
}

export function registryState(
  processes: RegisteredProcess[],
): NonNullable<InMemoryProcessRegistryAdapter["state"]> {
  return { bootTimeSeconds: 1000, processes, intents: [], suspects: [] };
}

export async function bootProcessService({
  saved,
  prepare,
  shellReads,
  ptyProcess = false,
}: ProcessTestBedOptions): Promise<ProcessTestBed> {
  const shell = new FakeShellEnvironmentAdapter();
  shell.results.push(...(shellReads ?? []));
  const port = new FakeProcessAdapter();
  const registry = new InMemoryProcessRegistryAdapter(saved);
  const watchdog = new FakeWatchdogAdapter();
  const ptys = new FakePtyAdapter();
  const ptyRuntime: PtyRuntimePort & PtyProcessLinkPort = ptyProcess
    ? new ChannelPtyRuntimeAdapter(new FakeLoggerAdapter())
    : new FakePtyRuntimeAdapter(
        ptys,
        new FakePtyScreenAdapter(),
        new FakeLoggerAdapter(),
      );
  prepare(port);
  const { module, logger } = await createCoreTestingModule({
    dialect: new InMemoryDatabaseDialectAdapter(),
    env: { VERDIKT_SHELL_ENV: shellReads === null ? "skip" : "read" },
    imports: [
      CorePtyModule,
      CoreProcessModule.forRoot({
        watchdogArgs: [],
        timings: {
          scanMs: 5,
          hangupMs: 20,
          graceMs: 20,
          shutdownGraceMs: 20,
          cleanupGraceMs: 20,
          killWaitMs: 20,
          pollMs: 2,
          watchdogRestartMs: 1,
        },
      }),
    ],
    overrides: [
      { provide: PROCESS_PORT, useValue: port },
      { provide: PROCESS_REGISTRY_PORT, useValue: registry },
      { provide: WATCHDOG_PORT, useValue: watchdog },
      { provide: SHELL_ENVIRONMENT_PORT, useValue: shell },
      { provide: PTY_RUNTIME_PORT, useValue: ptyRuntime },
      { provide: PTY_PROCESS_LINK, useValue: ptyRuntime },
    ],
  });
  const service = module.get(ProcessService);
  service.onApplicationBootstrap();
  await service.whenReady();
  const startPtyProcess = (): { stop(): void } => {
    const channel = new MessageChannel();
    void new PtyRunnerService(
      ptys,
      new FakePtyScreenAdapter(),
      new FakeLoggerAdapter(),
    ).serve(channel.port2);
    if (!ptyProcess) {
      throw new Error("the test bed runs no pty process");
    }
    ptyRuntime.connect(channel.port1);
    return { stop: () => channel.port1.close() };
  };
  return {
    module,
    logger,
    port,
    registry,
    watchdog,
    shell,
    ptys,
    service,
    ptyService: module.get(PtyService),
    startPtyProcess,
  };
}

export async function bootRealProcessService({
  launchEnv = null,
}: {
  launchEnv?: Record<string, string> | null;
} = {}): Promise<RealProcessBed> {
  const port = new NodeProcessAdapter(new FakeLoggerAdapter(), hostPlatform());
  const shell = new FakeShellEnvironmentAdapter();
  if (launchEnv !== null) {
    shell.launchEnv = launchEnv;
  }
  await port.onModuleInit();
  const { module, logger } = await createCoreTestingModule({
    dialect: new InMemoryDatabaseDialectAdapter(),
    env: { VERDIKT_SHELL_ENV: "skip" },
    imports: [CoreProcessModule.forRoot({ watchdogArgs: [] })],
    overrides: [
      { provide: PROCESS_PORT, useValue: port },
      {
        provide: PROCESS_REGISTRY_PORT,
        useValue: new InMemoryProcessRegistryAdapter(),
      },
      { provide: WATCHDOG_PORT, useValue: new FakeWatchdogAdapter() },
      { provide: SHELL_ENVIRONMENT_PORT, useValue: shell },
    ],
  });
  const service = module.get(ProcessService);
  service.onApplicationBootstrap();
  await service.whenReady();
  return {
    module,
    logger,
    service,
    close: async () => {
      await service.stopAll();
      await module.close();
    },
  };
}

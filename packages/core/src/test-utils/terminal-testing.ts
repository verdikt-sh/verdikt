import type { MessageChannel } from "node:worker_threads";

import {
  type AgentProviderPort,
  AgentProviderService,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import { DefaultAgentService } from "@repo/core/modules/agent-provider/services/default-agent/default-agent.service";
import { CLAUDE_AGENT } from "@repo/core/modules/claude-code/domain/claude-agent/claude-agent.catalog";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { FlowService } from "@repo/core/modules/flow/flow.service";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { PreferenceService } from "@repo/core/modules/preference/preference.service";
import type { ProcessService } from "@repo/core/modules/process/process.service";
import { FakePtyRuntimeAdapter } from "@repo/core/modules/pty/adapters/pty-runtime/fake-pty-runtime.adapter";
import { PTY_PROCESS_LINK } from "@repo/core/modules/pty/adapters/pty-runtime/pty-process-link.port";
import { PTY_RUNTIME_PORT } from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import { FakePtyScreenAdapter } from "@repo/core/modules/pty/adapters/pty-screen/fake-pty-screen.adapter";
import { FakePtyAdapter } from "@repo/core/modules/pty/adapters/pty/fake-pty.adapter";
import { NodePtyAdapter } from "@repo/core/modules/pty/adapters/pty/node-pty.adapter";
import type { Pty } from "@repo/core/modules/pty/adapters/pty/pty.port";
import { CorePtyModule } from "@repo/core/modules/pty/pty.module";
import type {
  ManagedPty,
  PtyService,
} from "@repo/core/modules/pty/pty.service";
import type { ScriptService } from "@repo/core/modules/script/script.service";
import { FakeHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/fake-hook-receiver.adapter";
import { HOOK_RECEIVER_PORT } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { HOOK_TOKEN_VARIABLE } from "@repo/core/modules/session/domain/session/session.types";
import { ConversationQueueService } from "@repo/core/modules/session/services/conversation-queue/conversation-queue.service";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import type { TaskService } from "@repo/core/modules/task/task.service";
import { OfferedTerminalPortsService } from "@repo/core/modules/terminal/services/offered-terminal-ports/offered-terminal-ports.service";
import { OpenTerminalsService } from "@repo/core/modules/terminal/services/open-terminals/open-terminals.service";
import { TerminalPlaceService } from "@repo/core/modules/terminal/services/terminal-place/terminal-place.service";
import { CoreTerminalModule } from "@repo/core/modules/terminal/terminal.module";
import { TerminalService } from "@repo/core/modules/terminal/terminal.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import type { ProcessTestBed } from "@repo/core/test-utils/process-testing";
import {
  bootScripts,
  type ScriptBed,
} from "@repo/core/test-utils/script-testing";
import { vi } from "vitest";

const CLAUDE: AgentProviderPort = {
  description: CLAUDE_AGENT,
  find: () => Promise.resolve(null),
  models: null,
  sessions: null,
  unattended: null,
  signIn: null,
  print: null,
  cost: null,
};

export const TERMINAL_SIZE = { cols: 80, rows: 24 };

export function terminalServiceOf(
  bed: ProcessTestBed,
  {
    scripts,
    sessions,
    tasks,
    flows,
    preferences,
    graceMs,
  }: {
    scripts: ScriptService;
    sessions: SessionService;
    tasks: TaskService;
    flows: FlowService;
    preferences: PreferenceService;
    graceMs: number;
  },
): TerminalService {
  return new TerminalService(
    new OpenTerminalsService(),
    bed.ptyService,
    new TerminalPlaceService(
      scripts,
      sessions,
      tasks,
      bed.module.get(ShellEnvironmentService),
      flows,
      new AgentProviderService(
        [CLAUDE],
        new DefaultAgentService([CLAUDE], preferences),
      ),
    ),
    sessions,
    flows,
    new ClockService(new FakeClockAdapter()),
    new OfferedTerminalPortsService(),
    bed.module.get(LoggingService),
    { graceMs },
  );
}

export function realShellIn(cwd: string): Pty {
  return new NodePtyAdapter(new FakeLoggerAdapter()).spawn({
    command: "/bin/bash",
    args: ["--norc", "--noprofile", "-i"],
    cwd,
    env: { PATH: "/usr/bin:/bin" },
    size: TERMINAL_SIZE,
  });
}

export interface TaskTerminalBed extends ScriptBed {
  ptys: FakePtyAdapter;
  runtime: FakePtyRuntimeAdapter;
  terminals: TerminalService;
}

export async function bootTaskTerminals(): Promise<TaskTerminalBed> {
  const ptys = new FakePtyAdapter();
  const runtime = new FakePtyRuntimeAdapter(
    ptys,
    new FakePtyScreenAdapter(),
    new FakeLoggerAdapter(),
  );
  const bed = await bootScripts({
    imports: [CorePtyModule, CoreTerminalModule.forRoot()],
    overrides: [
      { provide: PTY_RUNTIME_PORT, useValue: runtime },
      { provide: PTY_PROCESS_LINK, useValue: runtime },
    ],
  });
  return {
    ...bed,
    ptys,
    runtime,
    terminals: bed.module.get(TerminalService),
  };
}

export async function placeConversation(
  bed: TaskTerminalBed,
  place: { sessionId: string; file: string },
): Promise<void> {
  const rows = bed.module.get<symbol, SessionRepositoryPort>(
    SESSION_REPOSITORY,
    { strict: false },
  );
  const session = await rows.getById(place.sessionId);
  if (session === null) {
    throw new Error("the bed has no such session");
  }
  session.locate(place.file, bed.clock.now());
  await rows.save(session);
}

export function hookReceiverOf(bed: TaskTerminalBed): FakeHookReceiverAdapter {
  const receiver = bed.module.get<symbol, unknown>(HOOK_RECEIVER_PORT, {
    strict: false,
  });
  if (!(receiver instanceof FakeHookReceiverAdapter)) {
    throw new TypeError("the bed does not run the fake hook receiver");
  }
  return receiver;
}

export function hookTokenOf(bed: TaskTerminalBed, ptyIndex: number): string {
  const token = bed.ptys.spawned[ptyIndex]?.input.env[HOOK_TOKEN_VARIABLE];
  if (token === undefined) {
    throw new Error("the bed started no claude with a hook token");
  }
  return token;
}

export function deliverHookOf(
  bed: TaskTerminalBed,
  { ptyIndex, event }: { ptyIndex: number; event: string },
): boolean {
  return hookReceiverOf(bed).deliver({
    token: hookTokenOf(bed, ptyIndex),
    event,
    body: {},
  });
}

export function inSessionQueue(
  bed: TaskTerminalBed,
  { sessionId, work }: { sessionId: string; work: () => Promise<void> },
): Promise<void> {
  return bed.module
    .get(SessionWriteService, { strict: false })
    .run(sessionId, work);
}

export interface KeptSession {
  state: string;
  status: string;
  archived: boolean;
}

export async function keptSessionOf(
  bed: TaskTerminalBed,
  sessionId: string,
): Promise<KeptSession | null> {
  const row = await bed.module
    .get<symbol, SessionRepositoryPort>(SESSION_REPOSITORY, { strict: false })
    .getById(sessionId);
  return row === null
    ? null
    : { state: row.state, status: row.status, archived: row.isArchived() };
}

export function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function closeOf(port: MessageChannel["port1"]): { closed: boolean } {
  const seen = { closed: false };
  port.on("close", () => {
    seen.closed = true;
  });
  return seen;
}

export function framesOf(port: MessageChannel["port1"]): unknown[] {
  const frames: unknown[] = [];
  port.on("message", (frame: unknown) => {
    frames.push(frame);
  });
  return frames;
}

export function holdOpening(service: PtyService): {
  started: Promise<void>;
  arrive: () => void;
} {
  const start = service.start.bind(service);
  const started = Promise.withResolvers<void>();
  const arrival = Promise.withResolvers<void>();
  vi.spyOn(service, "start").mockImplementationOnce(
    async (input): Promise<ManagedPty> => {
      const pty = await start(input);
      started.resolve();
      await arrival.promise;
      return pty;
    },
  );
  return { started: started.promise, arrive: () => arrival.resolve() };
}

export function holdReap(service: ProcessService): {
  reap: ReturnType<typeof vi.spyOn>;
  release: () => void;
} {
  const reap = service.reap.bind(service);
  const gate = Promise.withResolvers<void>();
  const spy = vi
    .spyOn(service, "reap")
    .mockImplementation(async (id: string) => {
      await gate.promise;
      return reap(id);
    });
  return { reap: spy, release: () => gate.resolve() };
}

export type StartMoment = "waiting" | "spawning";

export interface Meanwhile {
  at: StartMoment | null;
  call: () => void;
}

export function callsMeanwhile(bed: TaskTerminalBed): Meanwhile {
  const meanwhile: Meanwhile = { at: null, call: () => {} };
  const reached = (at: StartMoment): void => {
    if (meanwhile.at !== at) return;
    meanwhile.at = null;
    meanwhile.call();
  };
  const queue = bed.module.get(ConversationQueueService, { strict: false });
  const waits = queue.start.bind(queue);
  vi.spyOn(queue, "start").mockImplementation((sessionId, queued) => {
    const started = waits(sessionId, queued);
    reached("waiting");
    return started;
  });
  const sessions = bed.module.get(SessionService);
  const starts = sessions.start.bind(sessions);
  vi.spyOn(sessions, "start").mockImplementation((input, spawn) =>
    starts(input, (start) => {
      reached("spawning");
      return spawn(start);
    }),
  );
  return meanwhile;
}

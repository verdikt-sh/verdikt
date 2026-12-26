import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { MessageChannel } from "node:worker_threads";

import type { DynamicModule, Type } from "@nestjs/common";
import { CoreArchiveModule } from "@repo/core/modules/archive/archive.module";
import { ArchiveTaskCommand } from "@repo/core/modules/archive/commands/archive-task/archive-task.command";
import { AwaitArchiveQuery } from "@repo/core/modules/archive/queries/await-archive/await-archive.query";
import type { DatabaseDialectPort } from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import { CoreDocumentModule } from "@repo/core/modules/document/document.module";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { FakePtyRuntimeAdapter } from "@repo/core/modules/pty/adapters/pty-runtime/fake-pty-runtime.adapter";
import { PTY_PROCESS_LINK } from "@repo/core/modules/pty/adapters/pty-runtime/pty-process-link.port";
import { PTY_RUNTIME_PORT } from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import { FakePtyScreenAdapter } from "@repo/core/modules/pty/adapters/pty-screen/fake-pty-screen.adapter";
import { FakePtyAdapter } from "@repo/core/modules/pty/adapters/pty/fake-pty.adapter";
import { CorePtyModule } from "@repo/core/modules/pty/pty.module";
import {
  type ScriptName,
  ScriptService,
} from "@repo/core/modules/script/script.service";
import { ScriptViewService } from "@repo/core/modules/script/services/script-view/script-view.service";
import { TEARDOWN_TIMINGS } from "@repo/core/modules/script/services/teardown-wait/teardown-wait.config";
import { SessionService } from "@repo/core/modules/session/session.service";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import { TurnTaskCommand } from "@repo/core/modules/task/commands/turn-task/turn-task.command";
import { type TaskState } from "@repo/core/modules/task/task.service";
import { OpenTerminalCommand } from "@repo/core/modules/terminal/commands/open-terminal/open-terminal.command";
import { CoreTerminalModule } from "@repo/core/modules/terminal/terminal.module";
import { TerminalService } from "@repo/core/modules/terminal/terminal.service";
import {
  bootScripts,
  fileDatabase,
  reopenScripts,
  SCRIPT_TEST_WORKTREES,
  type ScriptBed,
  scriptTaskId,
} from "@repo/core/test-utils/script-testing";
import { soloServerModules } from "@repo/core/test-utils/server-testing";
import type { PlayedScenario } from "@repo/core/test-utils/service-player";
import {
  firstSessionIdOf,
  type TaskCreationBed,
  type TaskCreationBedOptions,
} from "@repo/core/test-utils/task-creation-testing";
import { TERMINAL_SIZE } from "@repo/core/test-utils/terminal-testing";

export interface TaskRunWorld {
  first: ScriptBed;
  bed: TaskCreationBed;
  top: string;
  terminals: { opened: number };
}

export interface TaskRunOperation {
  name: string;
  run: (world: TaskRunWorld) => Promise<unknown>;
}

export const TASK = scriptTaskId(1);
const TITLE = "Fix the login";
const EARLIER_TASK = 2;
const EARLIER = "Trust the scripts";
const EARLIER_WORKTREE = `${SCRIPT_TEST_WORKTREES}/trust-the-scripts`;
export const LATER_SESSION = "0193f5a0-7c1e-7a00-8000-0000000000c2";
const SCRIPTS = {
  launch: "#!/usr/bin/env bash\npnpm dev &\n",
  teardown: "#!/usr/bin/env bash\ndocker compose down &\n",
} satisfies Readonly<Record<ScriptName, string>>;
export const SCRIPT_NAMES = ["launch", "teardown"] as const;
const TEARDOWN_MS = 200;
const QUIET_TURNS = 60;
const CHILD_PIDS = 100_000;
const AFTER_ITS_SCRIPT = Number.MAX_SAFE_INTEGER;
function importsOf(): (Type | DynamicModule)[] {
  return [
    CorePtyModule,
    CoreTerminalModule.forRoot(),
    CoreDocumentModule,
    ...soloServerModules(),
    CoreSyncModule.forRoot({ scriptFile: null }),
    CoreArchiveModule,
  ];
}

function linkedPtys(): FakePtyAdapter {
  return new FakePtyAdapter();
}

function optionsIn(
  top: string,
  ptys: FakePtyAdapter,
): Required<Pick<TaskCreationBedOptions, "imports" | "overrides">> & {
  dialect: DatabaseDialectPort;
} {
  const runtime = new FakePtyRuntimeAdapter(
    ptys,
    new FakePtyScreenAdapter(),
    new FakeLoggerAdapter(),
  );
  return {
    imports: importsOf(),
    overrides: [
      { provide: TEARDOWN_TIMINGS, useValue: { teardownMs: TEARDOWN_MS } },
      { provide: PTY_RUNTIME_PORT, useValue: runtime },
      { provide: PTY_PROCESS_LINK, useValue: runtime },
    ],
    dialect: fileDatabase(join(top, "app.db")),
  };
}

function linkPtysToTheProcesses(
  { processes }: Pick<ScriptBed, "processes">,
  ptys: FakePtyAdapter,
): void {
  const spawn = ptys.spawn.bind(ptys);
  ptys.spawn = (input) => {
    const pty = spawn(input);
    processes.addRow({ pid: pty.pid, ppid: processes.selfPid() });
    return pty;
  };
  const exit = processes.exit.bind(processes);
  processes.exit = (pid, ended) => {
    exit(pid, ended);
    ptys.spawned.find((pty) => pty.pid === pid)?.exit(ended);
  };
}

function leaveAProcessBehind({ processes }: ScriptBed): void {
  for (const script of SCRIPT_NAMES) {
    processes.answerFollowed(
      { command: "/usr/bin/env", args: ["bash", `.verdikt/${script}.sh`] },
      {
        code: 0,
        pieces: () => {
          const pid = processes.rows.at(-1)?.pid ?? 0;
          processes.addRow({
            pid: pid + CHILD_PIDS,
            ppid: pid,
            pgid: pid,
            startedAtSeconds: AFTER_ITS_SCRIPT,
          });
          return [{ stream: "out", text: `${script}\n` }];
        },
      },
    );
  }
}

function linkGitToTheDisk({ git, disk, scripts }: ScriptBed): void {
  const add = git.addWorktree.bind(git);
  const remove = git.removeWorktree.bind(git);
  git.addWorktree = async (input) => {
    const failure = await add(input);
    if (failure === null) {
      disk.makeFolder(input.path);
      for (const script of SCRIPT_NAMES) {
        scripts.write(`${input.path}/.verdikt/${script}.sh`, SCRIPTS[script]);
      }
    }
    return failure;
  };
  git.removeWorktree = async (input) => {
    const removal = await remove(input);
    if (removal === "removed") disk.dropFolder(input.path);
    return removal;
  };
}

export async function quiet(): Promise<void> {
  for (let round = 0; round < QUIET_TURNS; round += 1) await setImmediate();
}

async function trust(
  { module }: TaskCreationBed,
  { taskId, script }: { taskId: string; script: ScriptName },
): Promise<void> {
  const asked = await module.get(ScriptViewService).view(taskId, script);
  await module.get(ScriptService).approve({
    taskId,
    script,
    fingerprint: asked.state.question?.fingerprint ?? "",
  });
  await quiet();
}

export function turn(
  { bed }: TaskRunWorld,
  { taskId = TASK, state }: { taskId?: string; state: TaskState },
): Promise<void> {
  return bed.commands.execute(new TurnTaskCommand({ taskId, state }));
}

export function openSession(
  { bed, terminals }: TaskRunWorld,
  sessionId: string,
): Promise<void> {
  terminals.opened += 1;
  const terminalId = `terminal-${String(terminals.opened)}`;
  const { port2 } = new MessageChannel();
  bed.module.get(TerminalService).offerTerminalPort(terminalId, port2);
  return bed.commands.execute(
    new OpenTerminalCommand({
      terminalId,
      program: "claude",
      taskId: null,
      cwd: null,
      sessionId,
      ...TERMINAL_SIZE,
    }),
  );
}

export function newSession(
  { bed }: TaskRunWorld,
  id: string,
): Promise<unknown> {
  return bed.module.get(SessionService).create({
    id,
    taskId: TASK,
    prompt: "Read the plan",
    model: "opus",
    effort: "high",
    permissionMode: "own",
    fastMode: false,
  });
}

async function archive({ bed }: TaskRunWorld): Promise<void> {
  await bed.commands.execute(new ArchiveTaskCommand({ taskId: TASK }));
  await bed.queries.execute(new AwaitArchiveQuery({ taskId: TASK }));
}

function create({ first }: TaskRunWorld): Promise<unknown> {
  return first.createTask({ index: 1, title: TITLE });
}

export const TASK_RUN_OPERATIONS = {
  create: { name: "it is created", run: create },
  open: {
    name: "its session starts",
    run: (world) => openSession(world, firstSessionIdOf(TASK)),
  },
  turnOff: {
    name: "it is turned off",
    run: (world) => turn(world, { state: "off" }),
  },
  turnOn: {
    name: "it is turned on",
    run: (world) => turn(world, { state: "on" }),
  },
  archive: { name: "it is archived", run: archive },
  end: {
    name: "its session is turned off",
    run: ({ bed }) =>
      bed.module.get(SessionService).turn(firstSessionIdOf(TASK), "off"),
  },
} satisfies Readonly<Record<string, TaskRunOperation>>;

export type TaskRunStart = "not created" | "on" | "with claude running" | "off";

export async function openTaskRun(start: TaskRunStart): Promise<TaskRunWorld> {
  const top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-run-")));
  const ptys = linkedPtys();
  const first = await bootScripts(optionsIn(top, ptys));
  linkPtysToTheProcesses(first, ptys);
  leaveAProcessBehind(first);
  linkGitToTheDisk(first);
  const world = { first, bed: first, top, terminals: { opened: 0 } };
  const earlier = scriptTaskId(EARLIER_TASK);
  first.disk.makeFolder(EARLIER_WORKTREE);
  await first.createTask({ index: EARLIER_TASK, title: EARLIER });
  await quiet();
  await trust(first, { taskId: earlier, script: "launch" });
  await turn(world, { taskId: earlier, state: "off" });
  await quiet();
  await trust(first, { taskId: earlier, script: "teardown" });
  if (start !== "not created") {
    await create(world);
    await quiet();
  }
  if (start === "with claude running") {
    await openSession(world, firstSessionIdOf(TASK));
  }
  if (start === "off") await turn(world, { state: "off" });
  await quiet();
  return world;
}

export async function startTaskRunAgain(
  world: TaskRunWorld,
  { stopped, startAgain: resume }: PlayedScenario,
): Promise<void> {
  const { first, top } = world;
  if (!stopped) await world.bed.module.close();
  await resume();
  const { processes } = first;
  for (const { pid } of processes.rows.filter(
    (row) => row.pid !== processes.selfPid(),
  )) {
    processes.remove(pid);
  }
  const ptys = linkedPtys();
  linkPtysToTheProcesses(first, ptys);
  const bed = await reopenScripts(first, optionsIn(top, ptys));
  bed.clock.advance(first.clock.now().getTime() - bed.clock.now().getTime());
  bed.clock.advance(1000);
  Object.assign(world, { bed });
  await quiet();
}

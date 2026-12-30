import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { CommandQuestionService } from "@repo/core/modules/command-question/command-question.service";
import { CostService } from "@repo/core/modules/cost/cost.service";
import { DocumentService } from "@repo/core/modules/document/document.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { InsightsService } from "@repo/core/modules/insights/insights.service";
import { LabelService } from "@repo/core/modules/label/label.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import { AddRepoCommand } from "@repo/core/modules/repo/commands/add-repo/add-repo.command";
import { ScriptService } from "@repo/core/modules/script/script.service";
import type { SecretCipher } from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import {
  type FakeTaskCreation,
  fakeTaskCreationOf,
} from "@repo/core/test-utils/task-creation-testing";
import { type Actor, AT_THE_TERMINAL } from "@repo/host/command/actor";
import type { AppRequests } from "@repo/host/command/app-calls";
import type { CommandDoor } from "@repo/host/command/command-door";
import type { CommandExit } from "@repo/host/command/command-exit";
import {
  COMMAND_PROTOCOL,
  type CommandFrame,
} from "@repo/host/command/command-frames";
import type { AnyRunner } from "@repo/host/command/command-plan";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandServer } from "@repo/host/command/command-server";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostCommandSpaces } from "@repo/host/command/host-command-spaces";
import { runnerOf } from "@repo/host/command/runners/index";
import type { CommandSpaces } from "@repo/host/command/space-boundary";
import type { AppAnswer, AppRequest } from "@repo/host/host-protocol";
import { HostModule } from "@repo/host/host.module";
import { hostRouter, type HostServices } from "@repo/host/rpc/host.router";

export const COMMAND_ROOT = "/code/platform";
export const ANSWER_WAIT_MS = 150;

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

export interface CommandRunOptions {
  readonly cwd?: string;
  readonly actor?: Actor;
  readonly tty?: boolean;
  readonly stdin?: string | null;
  readonly answer?: string | null;
  readonly width?: number | null;
  readonly name?: string;
  readonly signal?: AbortSignal;
  readonly tool?: CommandDoor["tool"];
}

export interface CommandRan {
  readonly exit: CommandExit | null;
  readonly out: string;
  readonly err: string;
  readonly asked: readonly string[];
  readonly frames: readonly CommandFrame[];
}

export interface BedTaskInput {
  readonly id: string;
  readonly sessionId: string;
  readonly prompt: string;
  readonly orgId?: string | null;
}

export class FakeApp implements AppRequests {
  public readonly requests: AppRequest[] = [];
  public answer: AppAnswer = "done";

  public ask(request: AppRequest): Promise<AppAnswer> {
    this.requests.push(request);
    return Promise.resolve(this.answer);
  }
}

export interface CommandBed {
  readonly desktop: FakeApp;
  readonly app: INestApplicationContext;
  readonly fakes: FakeTaskCreation;
  readonly services: HostServices;
  readonly questions: CommandQuestionService;
  readonly errors: unknown[];
  readonly spaces: CommandSpaces;
  quit(): Promise<void>;
  addRepo(root: string): Promise<void>;
  createTask(task: BedTaskInput): Promise<void>;
  run(argv: readonly string[], given?: CommandRunOptions): Promise<CommandRan>;
  close(): Promise<void>;
}

export function hostServicesOf(app: INestApplicationContext): HostServices {
  return {
    queryBus: app.get(QueryBus),
    commandBus: app.get(CommandBus),
    scripts: app.get(ScriptService),
    sessions: app.get(SessionService),
    commandQuestions: app.get(CommandQuestionService),
    questionFeed: new CommandQuestionFeed(app.get(CommandQuestionService)),
    commandWrites: new CommandWrites(),
    documents: app.get(DocumentService),
    archives: app.get(ArchiveService),
    sync: app.get(SyncService),
    insights: app.get(InsightsService),
    team: app.get(TeamService),
    flows: app.get(FlowService),
    tools: app.get(ToolService),
    problemReports: app.get(ProblemReportService),
    agentAccounts: app.get(AgentAccountService),
    automations: app.get(AutomationService),
    labels: app.get(LabelService),
    costs: app.get(CostService),
  };
}

export interface CommandBedOptions {
  readonly runners?: ReadonlyMap<string, AnyRunner>;
  readonly testServerFile?: string | null;
  readonly testSyncFile?: string | null;
  readonly cipher?: SecretCipher;
  readonly appChannel?: "dev" | "stable";
}

export async function bootCommands({
  runners = new Map<string, AnyRunner>(),
  testServerFile = null,
  testSyncFile = null,
  cipher = SILENT_KEYCHAIN,
  appChannel = "dev",
}: CommandBedOptions = {}): Promise<CommandBed> {
  const app = await NestFactory.createApplicationContext(
    HostModule.forRoot({
      env: {
        VERDIKT_APP_VERSION: "9.9.9",
        VERDIKT_APP_CHANNEL: appChannel,
        VERDIKT_HOST_ADAPTERS: "fake",
      },
      run: null,
      cipher,
      testServerFile,
      testSyncFile,
    }),
    { logger: false },
  );
  app.get(SystemService).markReady();
  const services = hostServicesOf(app);
  const fakes = fakeTaskCreationOf(app);
  fakes.git.addRepository({ root: COMMAND_ROOT, userName: "Ada" });
  fakes.picker.answer(COMMAND_ROOT);
  const repo = await services.commandBus.execute(new AddRepoCommand());
  const questions = services.commandQuestions;
  const errors: unknown[] = [];
  const desktop = new FakeApp();
  const stopping = new AbortController();
  const spaces = new HostCommandSpaces({
    tasks: app.get(TaskService),
    preferences: app.get(PreferenceService),
    server: app.get(ServerService),
    sessions: services.sessions,
    flows: services.flows,
  });
  const server = new CommandServer({
    router: hostRouter,
    services,
    app: desktop,
    runnerOf: (name) => runners.get(name) ?? runnerOf(name),
    logger: {
      debug: () => undefined,
      info: () => undefined,
      error: (_, fields) => {
        errors.push(fields?.err);
      },
    },
    stopping: stopping.signal,
    spaces,
    timings: { answerWaitMs: ANSWER_WAIT_MS, agentTimeoutMs: 100_000 },
  });
  return {
    app,
    desktop,
    services,
    questions,
    errors,
    spaces,
    fakes,
    run: async (argv, given = {}) => {
      const frames: CommandFrame[] = [];
      const asked: string[] = [];
      await server.serve(
        {
          v: COMMAND_PROTOCOL,
          token: null,
          argv,
          cwd: given.cwd ?? COMMAND_ROOT,
          pid: 1,
          stdin: given.stdin ?? null,
          tty: given.tty ?? false,
          width: given.width ?? null,
          name: given.name ?? "verdikt",
        },
        {
          actor: given.actor ?? AT_THE_TERMINAL,
          signal: given.signal ?? new AbortController().signal,
          tool: given.tool ?? null,
          send: (frame) => {
            frames.push(frame);
          },
          ask: (_, text) => {
            asked.push(text);
            return Promise.resolve(given.answer ?? null);
          },
        },
      );
      const textOf = (kind: "out" | "err"): string =>
        frames
          .flatMap((frame) => (frame.kind === kind ? [frame.text] : []))
          .join("\n");
      const last = frames.at(-1);
      return {
        exit: last?.kind === "exit" ? last.code : null,
        out: textOf("out"),
        err: textOf("err"),
        asked,
        frames,
      };
    },
    addRepo: async (root) => {
      fakes.git.addRepository({ root, userName: "Ada" });
      fakes.picker.answer(root);
      await services.commandBus.execute(new AddRepoCommand());
    },
    createTask: async ({ id, sessionId, prompt, orgId = null }) => {
      await services.commandBus.execute(
        new CreateTaskCommand({
          id,
          orgId,
          prompt,
          inputs: null,
          from: "base",
          repoId: repo?.id ?? "",
          startRef: null,
          labels: [],
          withoutTools: [],
          askToolsOf: [],
          stepsAgent: null,
          session: {
            id: sessionId,
            agent: null,
            model: "opus",
            effort: "high",
            permissionMode: "accept-edits",
            fastMode: false,
          },
        }),
      );
    },
    quit: () => {
      stopping.abort();
      return server.settled();
    },
    close: async () => {
      stopping.abort();
      await app.close();
    },
  };
}

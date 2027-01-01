import type { EnableCompileCacheResult } from "node:module";

import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { CommandBus, EventBus, ofType, QueryBus } from "@nestjs/cqrs";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { CommandQuestionService } from "@repo/core/modules/command-question/command-question.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CostService } from "@repo/core/modules/cost/cost.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { DocumentService } from "@repo/core/modules/document/document.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { InsightsService } from "@repo/core/modules/insights/insights.service";
import { LabelService } from "@repo/core/modules/label/label.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceChangedEvent } from "@repo/core/modules/preference/domain/preference/preference-changed.event";
import {
  type PreferenceName,
  PreferenceService,
} from "@repo/core/modules/preference/preference.service";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { PtyService } from "@repo/core/modules/pty/pty.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { TerminalService } from "@repo/core/modules/terminal/terminal.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { DatabaseFromNewerVersionError } from "@repo/db/migrator/database-migrator";
import { CommandDoors } from "@repo/host/command/command-doors";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { reportCompileCache } from "@repo/host/compile-cache";
import {
  HOST_APP_ANSWERED,
  HOST_CONNECT,
  HOST_ENV,
  HOST_FATAL,
  HOST_FATAL_REASON,
  HOST_FOLDER_PICKED,
  HOST_KEEP_AWAKE,
  HOST_MIGRATING,
  HOST_NOTIFICATION_PERMISSION,
  HOST_NOTIFICATION_TESTED,
  HOST_PAGE_GONE,
  HOST_PRESENCE_SEEN,
  HOST_READY,
  HOST_PTY_CHANNEL,
  HOST_PAGE_CACHE_CLEARED,
  HOST_SECRET_ANSWER,
  HOST_SERVICE,
  HOST_SHORTCUT_CHANGES,
  HOST_THEME,
  HOST_WAKE,
  type HostFatalReason,
  type HostToParentMessage,
  isParentToHostMessage,
  type ParentToHostMessage,
  readRunId,
} from "@repo/host/host-protocol";
import {
  HostModule,
  TEST_AGENTS_DB,
  type TestAgentsDb,
} from "@repo/host/host.module";
import { hostRouter, type HostServices } from "@repo/host/rpc/host.router";
import { toWakeSyncCommand } from "@repo/host/rpc/mappers/sync.mapper";
import { HostRpcServer, type ServerPort } from "@repo/host/rpc/rpc.server";
import { AppRequestChannel } from "@repo/host/transport/app-request-channel";
import { FolderPickChannel } from "@repo/host/transport/folder-pick-channel";
import { NotificationChannel } from "@repo/host/transport/notification-channel";
import { PageCacheChannel } from "@repo/host/transport/page-cache-channel";
import {
  createParentChannel,
  type ParentChannel,
} from "@repo/host/transport/parent-channel";
import { PresenceChannel } from "@repo/host/transport/presence-channel";
import { SecretChannel } from "@repo/host/transport/secret-channel";
import { createPinoLogger } from "@repo/logging/logger";

const THEME_PREFERENCES: ReadonlySet<PreferenceName> = new Set([
  "theme",
  "lightTheme",
  "darkTheme",
]);
const SHUTDOWN_TIMEOUT_MS = 3000;
const SECRET_TIMEOUT_MS = 60_000;

const PAGE_CACHE_TIMEOUT_MS = 60_000;
const PRESENCE_TIMEOUT_MS = 2000;

class HostCrash extends Error {
  public constructor(cause: unknown) {
    super("host crashed", { cause });
  }
}

function fatalReason(error: unknown): HostFatalReason {
  if (error instanceof HostCrash) {
    return HOST_FATAL_REASON.crashed;
  }
  if (error instanceof DatabaseFromNewerVersionError) {
    return HOST_FATAL_REASON.databaseFromNewerVersion;
  }
  if (CoreDatabaseModule.isDiskFull(error)) {
    return HOST_FATAL_REASON.diskFull;
  }
  return HOST_FATAL_REASON.bootFailed;
}

function describe(error: unknown): string {
  return error instanceof Error
    ? (error.stack ?? error.message)
    : String(error);
}

function readTestSeam(
  env: NodeJS.ProcessEnv,
  key:
    | typeof HOST_ENV.testServer
    | typeof HOST_ENV.testSync
    | typeof HOST_ENV.testReleases
    | typeof HOST_ENV.testLoad,
): string | null {
  const file = env[key];
  return file === undefined || file === "" ? null : file;
}

function isModuleAbsent(error: unknown): boolean {
  return (
    error instanceof Error &&
    Reflect.get(error, "code") === "ERR_MODULE_NOT_FOUND"
  );
}

async function main({
  channel,
  run,
  compileCache,
}: {
  channel: ParentChannel<ParentToHostMessage, HostToParentMessage>;
  run: string | null;
  compileCache: EnableCompileCacheResult;
}): Promise<void> {
  const crashed = Promise.withResolvers<never>();
  process.on("uncaughtException", (error) => {
    crashed.reject(new HostCrash(error));
  });
  process.on("unhandledRejection", (reason) => {
    crashed.reject(new HostCrash(reason));
  });

  const stopRequested = Promise.withResolvers<void>();
  const stopping = new AbortController();
  let deadline: NodeJS.Timeout | null = null;
  const requestShutdown = (): void => {
    deadline ??= setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS);
    stopping.abort();
    stopRequested.resolve();
  };
  process.once("SIGTERM", requestShutdown);
  process.once("SIGINT", requestShutdown);
  let hostLogger: LoggingService | null = null;
  const secrets = new SecretChannel({
    send: (request) => {
      channel.send(request);
    },
    timeoutMs: SECRET_TIMEOUT_MS,
    onUnknownAnswer: () => {
      hostLogger?.warn("the parent answered a secret request no one waits for");
    },
  });
  const pageCaches = new PageCacheChannel({
    send: (message) => {
      channel.send(message);
    },
    timeoutMs: PAGE_CACHE_TIMEOUT_MS,
  });
  const folders = new FolderPickChannel({
    send: (message) => {
      channel.send(message);
    },
  });
  const notifications = new NotificationChannel({
    send: (message) => {
      channel.send(message);
    },
  });
  const presence = new PresenceChannel({
    send: (message) => {
      channel.send(message);
    },
    timeoutMs: PRESENCE_TIMEOUT_MS,
  });
  const desktop = new AppRequestChannel({
    send: (message) => {
      channel.send(message);
    },
  });
  channel.onParentLost(() => {
    secrets.parentLost();
    pageCaches.parentLost();
    folders.parentLost();
    notifications.parentLost();
    presence.parentLost();
    desktop.parentLost();
    requestShutdown();
  });

  const pendingPorts: ServerPort[] = [];
  let connectPage: ((port: ServerPort) => void) | null = null;
  let ptys: PtyService | null = null;
  let pageGone: (() => void) | null = null;
  let wake: (() => void) | null = null;
  channel.onMessage((message, ports) => {
    if (message.type === HOST_SECRET_ANSWER) {
      secrets.answer(message);
      return;
    }
    if (message.type === HOST_PAGE_CACHE_CLEARED) {
      pageCaches.cleared(message);
      return;
    }
    if (message.type === HOST_FOLDER_PICKED) {
      folders.answer(message.requestId, message.path);
      return;
    }
    if (message.type === HOST_NOTIFICATION_TESTED) {
      notifications.tested(message.requestId, message.permission);
      return;
    }
    if (message.type === HOST_PRESENCE_SEEN) {
      presence.seen(message);
      return;
    }
    if (message.type === HOST_APP_ANSWERED) {
      desktop.answered(message.requestId, message.answer);
      return;
    }
    if (message.type === HOST_NOTIFICATION_PERMISSION) {
      notifications.permissionChanged(message.permission);
      return;
    }
    if (message.type === HOST_PAGE_GONE) {
      pageGone?.();
      return;
    }
    if (message.type === HOST_WAKE) {
      wake?.();
      return;
    }
    if (message.type === HOST_PTY_CHANNEL) {
      for (const port of ports) {
        if (ptys === null) {
          port.close();
        } else {
          ptys.connectPtyProcess(port);
        }
      }
      return;
    }
    if (message.type !== HOST_CONNECT) {
      requestShutdown();
      return;
    }
    for (const port of ports) {
      if (connectPage === null) {
        pendingPorts.push(port);
      } else {
        connectPage(port);
      }
    }
  });

  const app = await Promise.race([
    NestFactory.createApplicationContext(
      HostModule.forRoot({
        env: null,
        run,
        cipher: secrets,
        pageCaches,
        testServerFile: readTestSeam(process.env, HOST_ENV.testServer),
        testSyncFile: readTestSeam(process.env, HOST_ENV.testSync),
        testReleasesUrl: readTestSeam(process.env, HOST_ENV.testReleases),
        testLoad: readTestSeam(process.env, HOST_ENV.testLoad),
        onMigrating: () => channel.send({ type: HOST_MIGRATING }),
        pickFolder: () => folders.pick(),
        notifier: {
          notify: (notification) => notifications.notify(notification),
          test: () => notifications.test(),
          openSystemSettings: () => notifications.openSystemSettings(),
          clear: (scope) => notifications.clear(scope),
          permission: () => notifications.permission(),
        },
        presence: () => presence.look(),
        keepAwake: (isAwake) => {
          channel.send({ type: HOST_KEEP_AWAKE, isAwake });
        },
      }),
      { logger: ["error", "warn"], bufferLogs: true, abortOnError: false },
    ),
    crashed.promise,
  ]);
  const logger = app.get(LoggingService);
  app.useLogger(logger.nestLogger());
  hostLogger = logger;
  reportCompileCache(logger, compileCache);

  const processes = app.get(ProcessService);
  ptys = app.get(PtyService);
  const terminals = app.get(TerminalService);
  const sessions = app.get(SessionService);
  const services: HostServices = {
    queryBus: app.get(QueryBus),
    commandBus: app.get(CommandBus),
    scripts: app.get(ScriptService),
    sessions,
    commandQuestions: app.get(CommandQuestionService),
    questionFeed: new CommandQuestionFeed(app.get(CommandQuestionService)),
    commandWrites: new CommandWrites(),
    documents: app.get(DocumentService),
    archives: app.get(ArchiveService),
    sync: app.get(SyncService),
    insights: app.get(InsightsService),
    deviceStorage: app.get(DeviceStorageService),
    labels: app.get(LabelService),
    costs: app.get(CostService),
    team: app.get(TeamService),
    flows: app.get(FlowService),
    tools: app.get(ToolService),
    problemReports: app.get(ProblemReportService),
    agentAccounts: app.get(AgentAccountService),
    automations: app.get(AutomationService),
  };
  const commandDoors = new CommandDoors({
    services,
    app: desktop,
    processes,
    logger: logger.child({ context: "command" }),
    folder: app.get(CoreConfigService).dataPath("command"),
  });
  commandDoors.listenToSessions();
  const rpc = new HostRpcServer(
    hostRouter,
    ({ error, procedure, requestId, level }) => {
      logger[level]("rpc call failed", { procedure, requestId, err: error });
    },
  );
  rpc.acceptTerminalPorts((terminalId, port) => {
    terminals.offerTerminalPort(terminalId, port);
  });
  pageGone = () => {
    terminals.pageGone();
    sessions.view(null).catch((error: unknown) => {
      logger.error("the viewed session could not be forgotten", { err: error });
    });
  };
  wake = () => {
    services.commandBus
      .execute(toWakeSyncCommand({ orgId: null }))
      .catch((error: unknown) => {
        logger.error("the sync engine could not be woken", { err: error });
      });
    void services.automations.woke();
  };
  connectPage = (port) => {
    rpc.connect(port, services);
  };
  for (const port of pendingPorts.splice(0)) {
    connectPage(port);
  }
  const bootMs = app.get(SystemService).markReady();
  channel.send({ type: HOST_READY, bootMs, pid: process.pid });
  void commandDoors.openToPeople();
  services.automations.recovered().catch((error: unknown) => {
    logger.error("the runs of automations could not be taken up again", {
      err: error,
    });
  });
  const preferences = app.get(PreferenceService);
  const announceTheme = (): void => {
    Promise.all([
      preferences.get("theme"),
      preferences.get("lightTheme"),
      preferences.get("darkTheme"),
    ])
      .then(([mode, lightTheme, darkTheme]) => {
        channel.send({
          type: HOST_THEME,
          theme: { mode, lightTheme, darkTheme },
        });
      })
      .catch((error: unknown) => {
        logger.error("the theme could not be announced", { err: error });
      });
  };
  const announceShortcuts = (): void => {
    preferences
      .get("shortcuts")
      .then((changes) => {
        channel.send({ type: HOST_SHORTCUT_CHANGES, changes });
      })
      .catch((error: unknown) => {
        logger.error("the shortcuts could not be announced", { err: error });
      });
  };
  app
    .get(EventBus)
    .pipe(ofType(PreferenceChangedEvent))
    .subscribe((event) => {
      if (THEME_PREFERENCES.has(event.name)) announceTheme();
      if (event.name === "shortcuts") announceShortcuts();
    });
  announceTheme();
  announceShortcuts();
  const testAgents = process.env[HOST_ENV.testAgents];
  if (testAgents !== undefined && testAgents !== "") {
    const seam = await import("@repo/host/test-agents").catch(
      (error: unknown) => {
        if (isModuleAbsent(error)) return null;
        throw error;
      },
    );
    await Promise.race([
      seam?.startTestAgents(
        {
          processes,
          database: app.get<symbol, TestAgentsDb>(TEST_AGENTS_DB),
          logger,
          stopping: stopping.signal,
        },
        testAgents,
      ),
      stopRequested.promise,
      crashed.promise,
    ]);
  }

  await Promise.race([stopRequested.promise, crashed.promise]);
  await commandDoors.close();
  await sessions.quitting();
  await Promise.race([app.close(), crashed.promise]);
  process.exit(0);
}

export function runHost(compileCache: EnableCompileCacheResult): void {
  const channel = createParentChannel<ParentToHostMessage, HostToParentMessage>(
    isParentToHostMessage,
  );
  const run = readRunId(process.env);

  main({ channel, run, compileCache }).catch((error: unknown) => {
    const reason = fatalReason(error);
    const cause = error instanceof HostCrash ? error.cause : error;
    createPinoLogger({
      level: "fatal",
      bindings:
        run === null
          ? { service: HOST_SERVICE }
          : { service: HOST_SERVICE, run },
      destination: 1,
    }).fatal("host failed", { reason, err: cause });
    channel.send({ type: HOST_FATAL, reason, message: describe(cause) });
    process.exit(1);
  });
}

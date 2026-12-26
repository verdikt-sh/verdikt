import { join } from "node:path";
import { isatty } from "node:tty";
import { fileURLToPath } from "node:url";

import { HOST_ENV } from "@repo/host/host-protocol";
import { keymapOf, type QuitDecision } from "@repo/sdk/electron-bridge";
import {
  app,
  BrowserWindow,
  crashReporter,
  dialog,
  MessageChannelMain,
  Notification,
  powerMonitor,
  safeStorage,
  session,
} from "electron";

import { AppMenu } from "./app-menu.js";
import {
  registerSchemes,
  serveAppProtocol,
  serveDocumentFrame,
} from "./app-protocol.js";
import { appUpdates } from "./app-updates.js";
import { readBuildInfo } from "./build-info.js";
import { resolveChannel } from "./channel.js";
import { DeepLinkBroker } from "./deep-link-broker.js";
import { appLinkOf, deepLinkOf, parseDeepLink } from "./deep-link.js";
import { FolderPicker } from "./folder-picker.js";
import { relayFullScreen } from "./full-screen-relay.js";
import { hostFatalNotice } from "./host-fatal-notice.js";
import { HostPortBroker } from "./host-port-broker.js";
import {
  HOST_KILL_TIMEOUT_MS,
  HOST_STOP_TIMEOUT_MS,
  HostSupervisor,
  PtyProcessSupervisor,
} from "./host-supervisor.js";
import { keepShippedVariables } from "./launch-environment.js";
import { applyLaunchOverrides } from "./launch-overrides.js";
import { startLogging } from "./logger.js";
import { createMainWindow, showWindow } from "./main-window.js";
import { Notifier } from "./notifier.js";
import { ProblemReportBroker } from "./problem-report-broker.js";
import { PtyChannel, runsPtyProcess } from "./pty-channel.js";
import { QuitBroker } from "./quit-broker.js";
import { captureRendererLogs } from "./renderer-log.js";
import { reloadAfterCrash } from "./renderer-recovery.js";
import { resolveRendererSource } from "./renderer-source.js";
import { DEFAULT_RESTART_POLICY, hostRestartPolicy } from "./restart-policy.js";
import { SecretCipher } from "./secret-cipher.js";
import {
  enableSandboxForAllRenderers,
  guardWebContents,
  hardenSession,
  openSystemSettings,
} from "./security.js";
import { shellEnvironmentMode } from "./shell-environment-mode.js";
import { ShortcutBroker } from "./shortcut-broker.js";
import { ThemeSource } from "./theme-source.js";
import { stopInTurn } from "./utility-child-supervisor.js";
import { askBeforeClose } from "./window-close-guard.js";

const dev = !app.isPackaged;
const channel = resolveChannel({
  packaged: app.isPackaged,
  productName: app.getName(),
});
keepShippedVariables(process.env, channel.name);
const launch = applyLaunchOverrides({
  app,
  env: process.env,
  dev,
  platform: process.platform,
  productName: channel.productName,
});
if (launch.problem !== null) {
  process.stderr.write(`${launch.problem}\n`);
  process.exit(1);
}
const { inactive, underTest } = launch;
const hostRestart = hostRestartPolicy({
  env: process.env,
  channel: channel.name,
});
if (hostRestart.problem !== null) {
  process.stderr.write(`${hostRestart.problem}\n`);
  process.exit(1);
}
const { policy: hostPolicy } = hostRestart;
crashReporter.start({ uploadToServer: false });
registerSchemes();
enableSandboxForAllRenderers();
const launchLink =
  process.argv.find((arg) => parseDeepLink(arg, channel.name) !== null) ?? null;
const isPrimaryInstance = app.requestSingleInstanceLock({
  deepLink: launchLink,
});

const logging = startLogging({
  directory: app.getPath("logs"),
  dev,
  primary: isPrimaryInstance,
});
const logger = logging.main;
process.on("uncaughtExceptionMonitor", (error, origin) => {
  logger.error("main process uncaught exception", { origin, err: error });
});
process.on("unhandledRejection", (reason) => {
  logger.error("main process unhandled rejection", { err: reason });
});
const distDir = fileURLToPath(new URL("..", import.meta.url));
logger.info("Verdikt starting", {
  version: app.getVersion(),
  ...readBuildInfo(join(distDir, "build-info.json")),
  channel: channel.name,
  packaged: app.isPackaged,
  logs: app.getPath("logs"),
  crashDumps: app.getPath("crashDumps"),
});

const paths = {
  preload: join(distDir, "preload", "preload.cjs"),
  host: join(distDir, "host", "host.mjs"),
  ptyProcess: join(distDir, "host", "pty-process.mjs"),
  web: join(distDir, "web"),
};

const rendererSource = resolveRendererSource({
  env: process.env,
  webDistRoot: paths.web,
});

const BOOT_CONFIG_FILE = "boot-config.json";
const BOOT_CONFIG_DEADLINE_MS = 250;
const QUIT_ANSWER_WITHIN_MS = 500;

function isRendererOrigin(origin: string): boolean {
  return origin === rendererSource.origin;
}

function timing(label: string): void {
  logger.info("timing", {
    timing: label,
    ms: Number(performance.now().toFixed(1)),
  });
}

if (isPrimaryInstance) {
  start();
} else {
  logger.info("another instance is running, handing over to it");
  app.quit();
}

function start(): void {
  const themeSource = new ThemeSource({
    file: join(app.getPath("userData"), BOOT_CONFIG_FILE),
    deadlineMs: BOOT_CONFIG_DEADLINE_MS,
    logger,
  });
  const themeRestored = themeSource.restore();
  const childSettings = {
    logger,
    output: logging.openHostLog(),
    run: logging.run,
    policy: DEFAULT_RESTART_POLICY,
    stopTimeoutMs: HOST_STOP_TIMEOUT_MS,
    killTimeoutMs: HOST_KILL_TIMEOUT_MS,
  };
  const ptyProcess = new PtyProcessSupervisor({
    ...childSettings,
    entry: paths.ptyProcess,
  });
  ptyProcess.onReady((event) => {
    logger.info("pty process ready", { ...event });
  });
  const supervisor = new HostSupervisor({
    ...childSettings,
    policy: hostPolicy,
    entry: paths.host,
    env: {
      [HOST_ENV.nodeEnv]: dev ? "development" : "production",
      [HOST_ENV.databasePath]: join(app.getPath("userData"), "app.db"),
      [HOST_ENV.compileCacheDir]: join(
        app.getPath("userData"),
        "compile-cache",
      ),
      [HOST_ENV.version]: app.getVersion(),
      [HOST_ENV.channel]: channel.name,
      [HOST_ENV.logsDir]: app.getPath("logs"),
      [HOST_ENV.agentCommandExecutable]: process.execPath,
      [HOST_ENV.shellEnvironment]: shellEnvironmentMode({
        requested: process.env[HOST_ENV.shellEnvironment],
        platform: process.platform,
        fromTerminal: [0, 1, 2].some((fd) => isatty(fd)),
      }),
    },
  });
  supervisor.onReady((event) => {
    logger.info("host ready", { ...event });
  });
  supervisor.onTheme((theme) => themeSource.apply(theme));
  const secretCipher = new SecretCipher({
    storage: safeStorage,
    platform: process.platform,
    logger,
    plainTextAllowed: underTest,
  });
  supervisor.onSecretRequest((request) => {
    void secretCipher.answer(request).then((answer) => {
      supervisor.answerSecret(answer);
    });
  });
  let hostFailed = false;
  supervisor.onFatal((reason) => {
    const notice = hostFatalNotice(reason);
    if (notice === null) {
      return;
    }
    hostFailed = true;
    dialog.showErrorBox(notice.title, notice.detail);
    app.quit();
  });
  if (runsPtyProcess(process.env)) {
    new PtyChannel({
      host: supervisor,
      ptyProcess,
      createChannel: () => new MessageChannelMain(),
    }).listen();
  }
  const broker = new HostPortBroker({
    supervisor,
    logger,
    isTrustedOrigin: isRendererOrigin,
    extraPorts: underTest,
  });
  const shortcuts = new ShortcutBroker({
    platform: process.platform,
    logger,
    isTrustedOrigin: isRendererOrigin,
  });
  const deepLinks = new DeepLinkBroker({
    logger,
    isTrustedOrigin: isRendererOrigin,
  });
  const problemReports = new ProblemReportBroker({
    logger,
    isTrustedOrigin: isRendererOrigin,
  });

  let mainWindow: BrowserWindow | null = null;
  let stopping = false;
  const quits = new QuitBroker({
    logger,
    isTrustedOrigin: isRendererOrigin,
    answerWithinMs: QUIT_ANSWER_WITHIN_MS,
    onAsking: () => {
      if (mainWindow !== null) {
        showWindow(mainWindow, inactive);
      }
    },
  });
  const { broker: updates, offerMove } = appUpdates({
    logger,
    isTrustedOrigin: isRendererOrigin,
    channel,
  });
  const openMainWindow = (): void => {
    const window = createMainWindow({
      preload: paths.preload,
      url: rendererSource.url,
      inactive,
      theme: themeSource,
      onShown: () => timing("window-shown"),
    });
    captureRendererLogs(window.webContents, {
      logger: logging.renderer,
      verbose: dev,
      now: Date.now,
    });
    reloadAfterCrash(window.webContents, { logger, now: Date.now });
    shortcuts.attach(window.webContents);
    deepLinks.attach(window.webContents);
    problemReports.attach(window.webContents);
    quits.attach(window.webContents);
    updates.attach(window.webContents);
    relayFullScreen(window);
    askBeforeClose(window, {
      ask: () => quits.ask("window"),
      isQuitting: () => stopping || hostFailed,
    });
    window.on("closed", () => {
      mainWindow = null;
    });
    mainWindow = window;
  };

  const folderPicker = new FolderPicker({
    showOpenDialog: () =>
      mainWindow === null
        ? dialog.showOpenDialog({ properties: ["openDirectory"] })
        : dialog.showOpenDialog(mainWindow, { properties: ["openDirectory"] }),
    logger,
  });
  supervisor.onPickFolder((requestId) => {
    void folderPicker.pick().then((path) => {
      supervisor.folderPicked(requestId, path);
    });
  });

  const revealMainWindow = (): void => {
    if (!app.isReady()) {
      return;
    }
    if (mainWindow === null) {
      openMainWindow();
      return;
    }
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    if (!inactive) {
      mainWindow.focus();
    }
  };

  const menu = new AppMenu({
    platform: process.platform,
    logger,
    onAsk: (ask) => {
      revealMainWindow();
      if (ask === "check-for-updates") {
        updates.checkNow();
      } else {
        problemReports.offer(ask);
      }
    },
  });
  supervisor.onShortcutChanges((changes) => {
    const keymap = keymapOf(process.platform, changes);
    shortcuts.follow(keymap);
    menu.follow(keymap);
  });

  if (underTest) {
    Notification.prototype.show = (): void => {
      logger.info("a system notification is kept off the screen under test");
    };
  }
  const notifier = new Notifier({
    window: () => mainWindow,
    create: (options) => new Notification(options),
    open: (target) => {
      revealMainWindow();
      if (target !== null) {
        deepLinks.offer({ kind: "notification", target });
      }
    },
    permissionChanged: (permission) => {
      supervisor.notificationPermission(permission);
    },
    openSystemSettings,
    bundleId: channel.appId,
    platform: process.platform,
    supported: Notification.isSupported(),
    now: Date.now,
    logger,
  });
  supervisor.onReady(() => {
    supervisor.notificationPermission(notifier.permission());
  });
  supervisor.onNotify((notification) => {
    notifier.notify(notification);
  });
  supervisor.onTestNotification((requestId) => {
    void notifier.test().then((permission) => {
      supervisor.notificationTested(requestId, permission);
    });
  });
  supervisor.onClearNotifications((scope) => {
    notifier.clear(scope);
  });
  supervisor.onOpenNotificationSettings(() => {
    void notifier.openSystemSettings().catch((error: unknown) => {
      logger.warn("could not open the notification settings", { err: error });
    });
  });

  const receiveDeepLink = (raw: string): void => {
    const link = parseDeepLink(raw, channel.name);
    if (link === null) {
      logger.warn("ignored a deep link", { length: raw.length });
      return;
    }
    logger.info("deep link", { route: link.route, length: raw.length });
    const appLink = appLinkOf(link);
    if (appLink !== null) {
      deepLinks.offer(appLink);
    }
    revealMainWindow();
  };

  app.on("second-instance", (_event, _argv, _directory, data) => {
    const raw = deepLinkOf(data);
    if (raw === null) {
      revealMainWindow();
      return;
    }
    receiveDeepLink(raw);
  });

  app.on("open-url", (event, url) => {
    event.preventDefault();
    receiveDeepLink(url);
  });

  if (launchLink !== null) {
    receiveDeepLink(launchLink);
  }

  app.on("web-contents-created", (_event, contents) => {
    guardWebContents(contents, {
      getOrigin: () => rendererSource.origin,
      logger,
    });
  });

  let shutdownComplete = false;
  app.on("before-quit", (event) => {
    if (shutdownComplete) {
      return;
    }
    event.preventDefault();
    if (stopping) {
      return;
    }
    const decision: Promise<QuitDecision> = hostFailed
      ? Promise.resolve("quit")
      : quits.ask("app");
    void decision.then((answer) => {
      if (answer === "keep") {
        updates.kept();
      }
      if (answer === "keep" || stopping) {
        return;
      }
      stopping = true;
      void stopInTurn(
        [
          { name: "host", stop: () => supervisor.stop() },
          { name: "pty process", stop: () => ptyProcess.stop() },
        ],
        logger,
      ).finally(() => {
        shutdownComplete = true;
        updates.exit(() => app.quit());
      });
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      openMainWindow();
    }
  });

  void app.whenReady().then(async () => {
    timing("app-ready");
    broker.listen();
    deepLinks.listen();
    problemReports.listen();
    shortcuts.listen();
    quits.listen();
    updates.listen();
    supervisor.start();
    powerMonitor.on("resume", () => {
      supervisor.wake();
    });
    serveAppProtocol(() => paths.web, themeSource);
    serveDocumentFrame();
    hardenSession(session.defaultSession, () => rendererSource);
    await themeRestored;
    await offerMove();
    openMainWindow();
    menu.install();
    logger.info("renderer source", {
      kind: rendererSource.kind,
      url: rendererSource.url,
    });
  });
}

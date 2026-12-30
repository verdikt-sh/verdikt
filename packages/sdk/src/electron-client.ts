import { createORPCClient } from "@orpc/client";
import type { ClientLink } from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import type { ContractRouterClient } from "@orpc/contract";

import {
  APP_LINK_MESSAGE,
  APP_LINK_REQUEST,
  APP_MOVE_REQUEST,
  DESKTOP_GLOBAL,
  FULL_SCREEN_MESSAGE,
  HOST_LOST_MESSAGE,
  HOST_PORT_MESSAGE,
  HOST_PORT_REQUEST,
  HOST_RESTART_REQUEST,
  holdOf,
  isKeyPress,
  isNotification,
  isProblemReportAsk,
  isReleaseVersion,
  isShortcutFired,
  isUpdateBlock,
  NOTIFICATION_MESSAGE,
  PROBLEM_REPORT_MESSAGE,
  PROBLEM_REPORT_REQUEST,
  QUIT_ANSWER_MESSAGE,
  QUIT_REQUEST_MESSAGE,
  readAppLink,
  SHORTCUT_MESSAGE,
  SHORTCUT_PRESS_MESSAGE,
  SHORTCUT_RECORDING_MESSAGE,
  TYPING_READY_MESSAGE,
  UPDATE_BLOCKED_MESSAGE,
  UPDATE_CHECK_MESSAGE,
  UPDATE_INSTALL_REQUEST,
  UPDATE_READY_MESSAGE,
  UPDATE_REQUEST,
} from "./electron-bridge.js";
import type {
  AppLink,
  DesktopBridge,
  KeyPress,
  ProblemReportAsk,
  QuitAnswer,
  QuitSubject,
  ShortcutFired,
  UpdateBlock,
} from "./electron-bridge.js";
import {
  failingAsLost,
  HostUnavailableError,
  requestIdHeaders,
  tracingRequests,
} from "./exception-codes.js";
import type { PortLife } from "./exception-codes.js";
import type { HostContract } from "./index.js";
import type { Notification } from "./notification.contract.js";

export {
  exceptionCodeOf,
  failedRequestOf,
  HostConnectionLostError,
  HostUnavailableError,
  isHostConnectionLost,
  isHostUnavailable,
} from "./exception-codes.js";

export type HostClient = ContractRouterClient<HostContract>;

export type HostConnectionStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "restarting"
  | "lost";

export type ElectronHostConnection = {
  client: HostClient;
  transfer(frame: object, port: MessagePort): Promise<void>;
  onReconnect(listener: () => void): () => void;
  status(): HostConnectionStatus;
  onStatusChange(listener: () => void): () => void;
  restart(): void;
  onShortcut(listener: (fired: ShortcutFired) => void): () => void;
  onNotification(listener: (notification: Notification) => void): () => void;
  onAppLink(listener: (link: AppLink) => void): () => void;
  onProblemReportAsk(listener: (ask: ProblemReportAsk) => void): () => void;
  onQuitRequest(listener: (subject: QuitSubject) => void): () => void;
  answerQuit(answer: QuitAnswer): void;
  typingReady(): void;
  recordShortcut(recording: boolean): void;
  onShortcutPress(listener: (press: KeyPress | null) => void): () => void;
  fullScreen(): boolean;
  onFullScreenChange(listener: () => void): () => void;
  requestUpdate(version: string): void;
  updateReady(): string | null;
  onUpdateReady(listener: () => void): () => void;
  installUpdate(): void;
  updateBlocked(): UpdateBlock | null;
  onUpdateBlocked(listener: () => void): () => void;
  moveToApplications(): void;
  onUpdateCheck(listener: () => void): () => void;
  dispose(): void;
};

type HostLink = ClientLink<object>;

type Connection = { port: MessagePort; link: HostLink; life: PortLife };

type Waiter = {
  resolve(connection: Connection): void;
  reject(error: HostUnavailableError): void;
};

type ConnectionState = {
  target: Window;
  status: HostConnectionStatus;
  current: Connection | null;
  disposed: boolean;
  waiting: Waiter[];
  reconnectListeners: Set<() => void>;
  statusListeners: Set<() => void>;
  shortcutListeners: Set<(fired: ShortcutFired) => void>;
  hold: number | null;
  pressListeners: Set<(press: KeyPress | null) => void>;
  notifications: Inbox<Notification>;
  quitListeners: Set<(subject: QuitSubject) => void>;
  fullScreen: boolean;
  fullScreenListeners: Set<() => void>;
  appLinks: Inbox<AppLink>;
  problemReportAsks: Inbox<ProblemReportAsk>;
  updateReady: string | null;
  updateListeners: Set<() => void>;
  updateBlocked: UpdateBlock | null;
  updateCheckListeners: Set<() => void>;
};

type Inbox<Message> = {
  request: string | null;
  requested: boolean;
  listeners: Set<(message: Message) => void>;
  unheard: Message[];
};

function isDesktopBridge(bridge: unknown): bridge is DesktopBridge {
  return (
    typeof bridge === "object" &&
    bridge !== null &&
    typeof Reflect.get(bridge, "platform") === "string" &&
    typeof Reflect.get(bridge, "versions") === "object" &&
    Reflect.get(bridge, "versions") !== null &&
    typeof Reflect.get(bridge, "pathOfFile") === "function"
  );
}

export function getDesktopBridge(
  target: Window = window,
): DesktopBridge | null {
  const bridge: unknown = Reflect.get(target, DESKTOP_GLOBAL);
  return isDesktopBridge(bridge) ? bridge : null;
}

export function isDesktopShell(target: Window = window): boolean {
  return getDesktopBridge(target) !== null;
}

function messageType(event: MessageEvent, target: Window): unknown {
  return event.source === target
    ? Reflect.get(Object(event.data), "type")
    : null;
}

function fireShortcut(state: ConnectionState, event: MessageEvent): void {
  const fired: unknown = Reflect.get(Object(event.data), "shortcut");
  if (!isShortcutFired(fired)) {
    return;
  }
  state.hold = holdOf(fired) ?? state.hold;
  notify(state.shortcutListeners, { id: fired.id, index: fired.index });
}

function fireNotification(state: ConnectionState, event: MessageEvent): void {
  const shown: unknown = Reflect.get(Object(event.data), "notification");
  receive(state.notifications, isNotification(shown) ? shown : null);
}

function firePress(state: ConnectionState, event: MessageEvent): void {
  const press: unknown = Reflect.get(Object(event.data), "press");
  if (press === null || isKeyPress(press)) {
    notify(state.pressListeners, press);
  }
}

function problemReportAskIn(event: MessageEvent): ProblemReportAsk | null {
  const ask: unknown = Reflect.get(Object(event.data), "ask");
  return isProblemReportAsk(ask) ? ask : null;
}

function newInbox<Message>(request: string | null): Inbox<Message> {
  return { request, requested: false, listeners: new Set(), unheard: [] };
}

function receive<Message>(
  inbox: Inbox<Message>,
  message: Message | null,
): void {
  if (message === null) {
    return;
  }
  if (inbox.listeners.size === 0) {
    inbox.unheard =
      inbox.request === null ? [...inbox.unheard, message] : [message];
    return;
  }
  notify(inbox.listeners, message);
}

function listenTo<Message>(
  inbox: Inbox<Message>,
  options: { target: Window; listener: (message: Message) => void },
): () => void {
  const { target, listener } = options;
  const stop = addListener(inbox.listeners, listener);
  if (inbox.request !== null && !inbox.requested) {
    inbox.requested = true;
    target.postMessage({ type: inbox.request }, "*");
  }
  for (const unheard of inbox.unheard.splice(0)) {
    listener(unheard);
  }
  return stop;
}

function readyUpdate(state: ConnectionState, event: MessageEvent): void {
  const version: unknown = Reflect.get(Object(event.data), "version");
  if (isReleaseVersion(version)) {
    state.updateReady = version;
    notify(state.updateListeners);
  }
}

function blockUpdate(state: ConnectionState, event: MessageEvent): void {
  const block: unknown = Reflect.get(Object(event.data), "block");
  if (isUpdateBlock(block)) {
    state.updateBlocked = block;
    notify(state.updateListeners);
  }
}

function unavailable(state: ConnectionState): boolean {
  return state.disposed || state.status === "lost";
}

function currentConnection(
  state: ConnectionState,
): Connection | Promise<Connection> {
  if (state.current) {
    return state.current;
  }
  if (unavailable(state)) {
    return Promise.reject(new HostUnavailableError());
  }
  return new Promise<Connection>((resolve, reject) => {
    state.waiting.push({ resolve, reject });
  });
}

async function currentLink(state: ConnectionState): Promise<HostLink> {
  return (await currentConnection(state)).link;
}

async function transferOnCurrentPort(
  state: ConnectionState,
  frame: object,
  transferred: MessagePort,
): Promise<void> {
  const { port } = await currentConnection(state);
  port.postMessage(frame, [transferred]);
}

function setStatus(state: ConnectionState, status: HostConnectionStatus): void {
  if (state.status === status) {
    return;
  }
  state.status = status;
  notify(state.statusListeners);
}

function failWaiting(state: ConnectionState): void {
  for (const waiter of state.waiting.splice(0)) {
    waiter.reject(new HostUnavailableError());
  }
}

function endPort(life: PortLife): void {
  life.ended.abort();
}

function close(connection: Connection | null): void {
  if (connection) {
    endPort(connection.life);
    connection.port.close();
  }
}

function adoptPort(state: ConnectionState, port: MessagePort): void {
  const previous = state.current;
  const reconnected = state.status !== "connecting";
  console.info(
    reconnected ? "adopted a new host port" : "adopted the first host port",
  );
  const life: PortLife = { ended: new AbortController() };
  port.addEventListener("close", () => {
    endPort(life);
    if (state.current?.port === port) {
      state.current = null;
      if (!unavailable(state)) {
        setStatus(state, "reconnecting");
      }
    }
  });
  const connection: Connection = {
    port,
    life,
    link: failingAsLost(
      life,
      new RPCLink({
        port,
        headers: requestIdHeaders,
      }),
    ),
  };
  port.start();
  state.current = connection;
  for (const waiter of state.waiting.splice(0)) {
    waiter.resolve(connection);
  }
  close(previous);
  setStatus(state, "connected");
  if (reconnected) {
    notify(state.reconnectListeners);
  }
}

function loseHost(state: ConnectionState): void {
  closeConnection(state);
  setStatus(state, "lost");
  failWaiting(state);
}

function restartHost(state: ConnectionState): void {
  if (state.status !== "lost" || state.disposed) {
    return;
  }
  setStatus(state, "restarting");
  state.target.postMessage({ type: HOST_RESTART_REQUEST }, "*");
}

function notify<Args extends unknown[]>(
  listeners: ReadonlySet<(...args: Args) => void>,
  ...args: NoInfer<Args>
): void {
  for (const listener of listeners) {
    listener(...args);
  }
}

function addListener<Listener>(
  listeners: Set<Listener>,
  listener: Listener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function closeConnection(state: ConnectionState): void {
  const current = state.current;
  state.current = null;
  close(current);
}

export function connectElectronHost(
  target: Window = window,
): ElectronHostConnection {
  const state: ConnectionState = {
    target,
    status: "connecting",
    current: null,
    disposed: false,
    waiting: [],
    reconnectListeners: new Set(),
    statusListeners: new Set(),
    shortcutListeners: new Set(),
    hold: null,
    pressListeners: new Set(),
    notifications: newInbox(null),
    quitListeners: new Set(),
    fullScreen: false,
    fullScreenListeners: new Set(),
    appLinks: newInbox(APP_LINK_REQUEST),
    problemReportAsks: newInbox(PROBLEM_REPORT_REQUEST),
    updateReady: null,
    updateListeners: new Set(),
    updateBlocked: null,
    updateCheckListeners: new Set(),
  };

  const onMessage = (event: MessageEvent): void => {
    const type = messageType(event, target);
    if (type === HOST_PORT_MESSAGE) {
      const port = event.ports[0];
      if (port) {
        adoptPort(state, port);
      }
    } else if (type === HOST_LOST_MESSAGE) {
      loseHost(state);
    } else if (type === SHORTCUT_MESSAGE) {
      fireShortcut(state, event);
    } else if (type === SHORTCUT_PRESS_MESSAGE) {
      firePress(state, event);
    } else if (type === NOTIFICATION_MESSAGE) {
      fireNotification(state, event);
    } else if (type === APP_LINK_MESSAGE) {
      receive(
        state.appLinks,
        readAppLink(Reflect.get(Object(event.data), "link")),
      );
    } else if (type === PROBLEM_REPORT_MESSAGE) {
      receive(state.problemReportAsks, problemReportAskIn(event));
    } else if (type === QUIT_REQUEST_MESSAGE) {
      const subject =
        Reflect.get(Object(event.data), "subject") === "window"
          ? "window"
          : "app";
      notify(state.quitListeners, subject);
    } else if (type === FULL_SCREEN_MESSAGE) {
      state.fullScreen = Reflect.get(Object(event.data), "fullScreen") === true;
      notify(state.fullScreenListeners);
    } else if (type === UPDATE_READY_MESSAGE) {
      readyUpdate(state, event);
    } else if (type === UPDATE_BLOCKED_MESSAGE) {
      blockUpdate(state, event);
    } else if (type === UPDATE_CHECK_MESSAGE) {
      notify(state.updateCheckListeners);
    }
  };

  const post = (message: object): void => {
    target.postMessage(message, "*");
  };
  target.addEventListener("message", onMessage);
  post({ type: HOST_PORT_REQUEST });

  const link = tracingRequests(() => currentLink(state));

  return {
    client: createORPCClient<HostClient>(link),
    transfer: (frame, port) => transferOnCurrentPort(state, frame, port),
    onReconnect: (listener) => addListener(state.reconnectListeners, listener),
    status: () => state.status,
    onStatusChange: (listener) => addListener(state.statusListeners, listener),
    restart: () => restartHost(state),
    onShortcut: (listener) => addListener(state.shortcutListeners, listener),
    onNotification: (listener) =>
      listenTo(state.notifications, { target, listener }),
    onAppLink: (listener) => listenTo(state.appLinks, { target, listener }),
    onProblemReportAsk: (listener) =>
      listenTo(state.problemReportAsks, { target, listener }),
    onQuitRequest: (listener) => addListener(state.quitListeners, listener),
    answerQuit: (answer) => post({ type: QUIT_ANSWER_MESSAGE, answer }),
    typingReady: () => post({ type: TYPING_READY_MESSAGE, hold: state.hold }),
    recordShortcut: (recording) =>
      post({ type: SHORTCUT_RECORDING_MESSAGE, recording }),
    onShortcutPress: (listener) => addListener(state.pressListeners, listener),
    fullScreen: () => state.fullScreen,
    onFullScreenChange: (listener) =>
      addListener(state.fullScreenListeners, listener),
    requestUpdate: (version) => post({ type: UPDATE_REQUEST, version }),
    updateReady: () => state.updateReady,
    onUpdateReady: (listener) => addListener(state.updateListeners, listener),
    installUpdate: () => post({ type: UPDATE_INSTALL_REQUEST }),
    updateBlocked: () => state.updateBlocked,
    onUpdateBlocked: (listener) => addListener(state.updateListeners, listener),
    moveToApplications: () => post({ type: APP_MOVE_REQUEST }),
    onUpdateCheck: (listener) =>
      addListener(state.updateCheckListeners, listener),
    dispose() {
      target.removeEventListener("message", onMessage);
      state.disposed = true;
      closeConnection(state);
      failWaiting(state);
    },
  };
}

import {
  APP_LINK_MESSAGE,
  APP_LINK_REQUEST,
  APP_MOVE_REQUEST,
  FULL_SCREEN_MESSAGE,
  DESKTOP_GLOBAL,
  type DesktopBridge,
  HOST_EXTRA_PORT_MESSAGE,
  HOST_EXTRA_PORT_REQUEST,
  HOST_LOST_MESSAGE,
  HOST_PORT_MESSAGE,
  HOST_PORT_REQUEST,
  HOST_RESTART_REQUEST,
  NOTIFICATION_MESSAGE,
  PROBLEM_REPORT_MESSAGE,
  PROBLEM_REPORT_REQUEST,
  QUIT_ANSWER_MESSAGE,
  QUIT_REQUEST_MESSAGE,
  SHORTCUT_MESSAGE,
  SHORTCUT_PRESS_MESSAGE,
  SHORTCUT_RECORDING_MESSAGE,
  TYPING_READY_MESSAGE,
  UPDATE_BLOCKED_MESSAGE,
  UPDATE_CHECK_MESSAGE,
  UPDATE_INSTALL_REQUEST,
  UPDATE_READY_MESSAGE,
  UPDATE_REQUEST,
} from "@repo/sdk/electron-bridge";
import { contextBridge, ipcRenderer, webUtils } from "electron";

const bridge: DesktopBridge = {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  pathOfFile: (file) => webUtils.getPathForFile(file) || null,
};

contextBridge.exposeInMainWorld(DESKTOP_GLOBAL, bridge);

window.addEventListener("message", (event: MessageEvent) => {
  if (event.source !== window) {
    return;
  }
  const data: unknown = event.data;
  if (typeof data !== "object" || data === null) {
    return;
  }
  const type: unknown = Reflect.get(data, "type");
  if (type === HOST_PORT_REQUEST) {
    ipcRenderer.send(HOST_PORT_REQUEST);
  } else if (type === HOST_EXTRA_PORT_REQUEST) {
    ipcRenderer.send(HOST_EXTRA_PORT_REQUEST);
  } else if (type === HOST_RESTART_REQUEST) {
    ipcRenderer.send(HOST_RESTART_REQUEST);
  } else if (type === APP_LINK_REQUEST) {
    ipcRenderer.send(APP_LINK_REQUEST);
  } else if (type === PROBLEM_REPORT_REQUEST) {
    ipcRenderer.send(PROBLEM_REPORT_REQUEST);
  } else if (type === QUIT_ANSWER_MESSAGE) {
    ipcRenderer.send(QUIT_ANSWER_MESSAGE, Reflect.get(data, "answer"));
  } else if (type === TYPING_READY_MESSAGE) {
    ipcRenderer.send(TYPING_READY_MESSAGE, Reflect.get(data, "hold"));
  } else if (type === SHORTCUT_RECORDING_MESSAGE) {
    ipcRenderer.send(
      SHORTCUT_RECORDING_MESSAGE,
      Reflect.get(data, "recording"),
    );
  } else if (type === UPDATE_REQUEST) {
    ipcRenderer.send(UPDATE_REQUEST, Reflect.get(data, "version"));
  } else if (type === UPDATE_INSTALL_REQUEST) {
    ipcRenderer.send(UPDATE_INSTALL_REQUEST);
  } else if (type === APP_MOVE_REQUEST) {
    ipcRenderer.send(APP_MOVE_REQUEST);
  }
});

ipcRenderer.on(HOST_PORT_MESSAGE, (event) => {
  window.postMessage({ type: HOST_PORT_MESSAGE }, "*", event.ports);
});

ipcRenderer.on(HOST_EXTRA_PORT_MESSAGE, (event) => {
  window.postMessage({ type: HOST_EXTRA_PORT_MESSAGE }, "*", event.ports);
});

ipcRenderer.on(HOST_LOST_MESSAGE, () => {
  window.postMessage({ type: HOST_LOST_MESSAGE }, "*");
});

ipcRenderer.on(SHORTCUT_MESSAGE, (_event, shortcut: unknown) => {
  window.postMessage({ type: SHORTCUT_MESSAGE, shortcut }, "*");
});

ipcRenderer.on(SHORTCUT_PRESS_MESSAGE, (_event, press: unknown) => {
  window.postMessage({ type: SHORTCUT_PRESS_MESSAGE, press }, "*");
});

ipcRenderer.on(NOTIFICATION_MESSAGE, (_event, notification: unknown) => {
  window.postMessage({ type: NOTIFICATION_MESSAGE, notification }, "*");
});

ipcRenderer.on(APP_LINK_MESSAGE, (_event, link: unknown) => {
  window.postMessage({ type: APP_LINK_MESSAGE, link }, "*");
});

ipcRenderer.on(PROBLEM_REPORT_MESSAGE, (_event, ask: unknown) => {
  window.postMessage({ type: PROBLEM_REPORT_MESSAGE, ask }, "*");
});

ipcRenderer.on(QUIT_REQUEST_MESSAGE, (_event, subject: unknown) => {
  window.postMessage({ type: QUIT_REQUEST_MESSAGE, subject }, "*");
});

ipcRenderer.on(FULL_SCREEN_MESSAGE, (_event, fullScreen: unknown) => {
  window.postMessage({ type: FULL_SCREEN_MESSAGE, fullScreen }, "*");
});

ipcRenderer.on(UPDATE_CHECK_MESSAGE, () => {
  window.postMessage({ type: UPDATE_CHECK_MESSAGE }, "*");
});

ipcRenderer.on(UPDATE_READY_MESSAGE, (_event, version: unknown) => {
  window.postMessage({ type: UPDATE_READY_MESSAGE, version }, "*");
});

ipcRenderer.on(UPDATE_BLOCKED_MESSAGE, (_event, block: unknown) => {
  window.postMessage({ type: UPDATE_BLOCKED_MESSAGE, block }, "*");
});

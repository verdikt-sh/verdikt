import type { CommandCard } from "./command-card.js";
import type {
  APP_LINK_REQUEST,
  APP_MOVE_REQUEST,
  DesktopBridge,
  HOST_EXTRA_PORT_REQUEST,
  HOST_PORT_REQUEST,
  HOST_RESTART_REQUEST,
  PROBLEM_REPORT_REQUEST,
  QUIT_ANSWER_MESSAGE,
  SHORTCUT_RECORDING_MESSAGE,
  TYPING_READY_MESSAGE,
  UPDATE_INSTALL_REQUEST,
  UPDATE_REQUEST,
} from "./electron-bridge.js";

export type PageRequest =
  | typeof APP_LINK_REQUEST
  | typeof APP_MOVE_REQUEST
  | typeof HOST_EXTRA_PORT_REQUEST
  | typeof HOST_PORT_REQUEST
  | typeof HOST_RESTART_REQUEST
  | typeof PROBLEM_REPORT_REQUEST
  | typeof QUIT_ANSWER_MESSAGE
  | typeof SHORTCUT_RECORDING_MESSAGE
  | typeof TYPING_READY_MESSAGE
  | typeof UPDATE_INSTALL_REQUEST
  | typeof UPDATE_REQUEST
  | keyof DesktopBridge;

export const electronBridgeCommands = {
  "verdikt:update-request": { partOf: "update check", effect: "read" },
  "verdikt:update-install-request": {
    command: "update install",
    help: "Install the newer version, which restarts Verdikt",
    also: ["upgrade"],
    effect: "ask",
    asks: "cannot-undo",
    question: "restart Verdikt on its new version, which ends what runs",
    done: "Installing the new version",
    example: "verdikt update install",
  },
  "verdikt:app-move-request": {
    command: "app move",
    help: "Move Verdikt to the Applications folder, which restarts it",
    effect: "ask",
    asks: "cannot-undo",
    question: "move Verdikt to Applications and restart it",
    done: "Moving Verdikt",
    example: "verdikt app move",
  },
  "verdikt:quit-answer": {
    command: "app quit",
    help: "Quit Verdikt: every session and script stops",
    also: ["close the app", "exit"],
    effect: "ask",
    asks: "cannot-undo",
    question: "quit Verdikt, which stops every session",
    done: "Quitting Verdikt",
    example: "verdikt app quit",
  },
  "verdikt:app-link-request": {
    none: "plumbing",
    because: "Asks for the link that opened the app and waits for the window",
  },
  "verdikt:problem-report-request": {
    partOf: "report create",
    effect: "read",
  },
  "verdikt:host-port-request": {
    none: "plumbing",
    because: "Hands the window the port it speaks to the host through",
  },
  "verdikt:host-extra-port-request": {
    none: "plumbing",
    because: "Hands the window one more port to the host",
  },
  "verdikt:host-restart-request": {
    none: "plumbing",
    because:
      "Starts the host again when it is gone, and the host is who answers a command; `app open` does it",
  },
  "verdikt:shortcut-recording": {
    none: "window",
    because:
      "Lets the window hear the keys of a shortcut being recorded; `preference set shortcuts` changes them",
  },
  "verdikt:typing-ready": {
    none: "window",
    because: "Says the window can take the keys typed while it opened",
  },
  platform: {
    none: "plumbing",
    because: "Tells the page which system it runs on",
  },
  versions: { partOf: "version", effect: "read" },
  pathOfFile: {
    none: "plumbing",
    because: "Finds the path of a file dropped on the window",
  },
} as const satisfies Readonly<Record<PageRequest, CommandCard>>;

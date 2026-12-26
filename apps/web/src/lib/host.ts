import { createTanstackQueryUtils } from "@orpc/tanstack-query";
import { DOCUMENT_FRAME_URL } from "@repo/sdk/electron-bridge";
import type {
  AppLink,
  KeyPress,
  ProblemReportAsk,
  QuitAnswer,
  QuitSubject,
  ShortcutFired,
  ShortcutId,
  UpdateBlock,
} from "@repo/sdk/electron-bridge";
import {
  connectElectronHost,
  getDesktopBridge,
  isDesktopShell,
} from "@repo/sdk/electron-client";
import type { HostConnectionStatus } from "@repo/sdk/electron-client";
import type { Notification } from "@repo/sdk/notification";
import { attachTerminal, openTerminal } from "@repo/sdk/terminal-channel";
import type {
  OpenTerminalOptions,
  TerminalHandle,
} from "@repo/sdk/terminal-channel";

import { trackActivity } from "~/lib/activity";

export const hostAvailable = isDesktopShell();

export const hostPlatform = getDesktopBridge()?.platform ?? null;

export const documentFrameUrl: string | null = hostAvailable
  ? DOCUMENT_FRAME_URL
  : null;

export type AskedShortcut = ShortcutFired & { chosen?: true };

const chosenListeners = new Set<(fired: AskedShortcut) => void>();

const connection = connectElectronHost();

connection.onShortcut(({ id }) => {
  trackActivity({ kind: "shortcut", name: id });
});

export const orpc = createTanstackQueryUtils(connection.client);

export function onHostReconnect(listener: () => void): () => void {
  return connection.onReconnect(listener);
}

export function hostConnectionStatus(): HostConnectionStatus {
  return connection.status();
}

export function onHostConnectionChange(listener: () => void): () => void {
  return connection.onStatusChange(listener);
}

export function restartHost(): void {
  connection.restart();
}

export function onShortcut(
  listener: (fired: AskedShortcut) => void,
): () => void {
  const stop = connection.onShortcut(listener);
  chosenListeners.add(listener);
  return () => {
    stop();
    chosenListeners.delete(listener);
  };
}

export function chooseShortcut(id: ShortcutId): void {
  for (const listener of chosenListeners) {
    listener({ id, index: 0, chosen: true });
  }
}

export function recordShortcut(recording: boolean): void {
  connection.recordShortcut(recording);
}

export function onShortcutPress(
  listener: (press: KeyPress | null) => void,
): () => void {
  return connection.onShortcutPress(listener);
}

export function onAppLink(listener: (link: AppLink) => void): () => void {
  return connection.onAppLink(listener);
}

export function onProblemReportAsk(
  listener: (ask: ProblemReportAsk) => void,
): () => void {
  return connection.onProblemReportAsk(listener);
}

export function onNotification(
  listener: (notification: Notification) => void,
): () => void {
  return connection.onNotification(listener);
}

export function onQuitRequest(
  listener: (subject: QuitSubject) => void,
): () => void {
  return connection.onQuitRequest(listener);
}

export function answerQuit(answer: QuitAnswer): void {
  connection.answerQuit(answer);
}

export function typingReady(): void {
  connection.typingReady();
}

export function hostFullScreen(): boolean {
  return connection.fullScreen();
}

export function onFullScreenChange(listener: () => void): () => void {
  return connection.onFullScreenChange(listener);
}

export function requestUpdate(version: string): void {
  connection.requestUpdate(version);
}

export function updateReady(): string | null {
  return connection.updateReady();
}

export function onUpdateReady(listener: () => void): () => void {
  return connection.onUpdateReady(listener);
}

export function installUpdate(): void {
  connection.installUpdate();
}

export function updateBlocked(): UpdateBlock | null {
  return connection.updateBlocked();
}

export function onUpdateBlocked(listener: () => void): () => void {
  return connection.onUpdateBlocked(listener);
}

export function moveToApplications(): void {
  connection.moveToApplications();
}

export function onUpdateCheck(listener: () => void): () => void {
  return connection.onUpdateCheck(listener);
}

export function openHostTerminal(
  options: OpenTerminalOptions,
): Promise<TerminalHandle> {
  return openTerminal(connection, options);
}

export function attachHostTerminal(
  terminalId: string,
): Promise<TerminalHandle> {
  return attachTerminal(connection, terminalId);
}

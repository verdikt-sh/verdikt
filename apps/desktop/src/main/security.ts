import type { Logger } from "@repo/logging/logger";
import { DOCUMENT_FRAME_URL } from "@repo/sdk/electron-bridge";
import { app, type Session, shell, type WebContents } from "electron";

import { devServerContentSecurityPolicy } from "./content-security-policy.js";
import type { RendererSource } from "./renderer-source.js";

const EXTERNAL_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);
const SYSTEM_SETTINGS_PROTOCOL = "x-apple.systempreferences:";
const ALLOWED_PERMISSIONS = new Set(["clipboard-sanitized-write"]);

function isExternalUrl(url: string): boolean {
  try {
    return EXTERNAL_PROTOCOLS.has(new URL(url).protocol);
  } catch {
    return false;
  }
}

function isSameOrigin(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

function loggedUrl(url: string): string | null {
  try {
    const { protocol, host } = new URL(url);
    return protocol === "https:" || protocol === "http:"
      ? `${protocol}//${host}`
      : protocol;
  } catch {
    return null;
  }
}

export function openExternally(url: string, logger: Logger): void {
  if (!isExternalUrl(url)) {
    logger.warn("blocked navigation to a non-web URL", { url: loggedUrl(url) });
    return;
  }
  shell.openExternal(url).catch((error: unknown) => {
    logger.error("failed to open an external URL", {
      url: loggedUrl(url),
      err: error,
    });
  });
}

export function openSystemSettings(url: string): Promise<void> {
  if (!url.startsWith(SYSTEM_SETTINGS_PROTOCOL)) {
    return Promise.reject(new Error("not a System Settings URL"));
  }
  return shell.openExternal(url);
}

export function guardWebContents(
  contents: WebContents,
  { getOrigin, logger }: { getOrigin: () => string; logger: Logger },
): void {
  contents.on("will-navigate", (event, url) => {
    if (!isSameOrigin(url, getOrigin())) {
      event.preventDefault();
      openExternally(url, logger);
    }
  });
  contents.on("will-frame-navigate", (event) => {
    if (!event.isMainFrame && event.url !== DOCUMENT_FRAME_URL) {
      event.preventDefault();
    }
  });
  contents.on("will-redirect", (event, url) => {
    if (!isSameOrigin(url, getOrigin())) {
      event.preventDefault();
    }
  });
  contents.on("will-attach-webview", (event) => {
    event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    openExternally(url, logger);
    return { action: "deny" };
  });
}

export function hardenSession(
  session: Session,
  getSource: () => RendererSource,
): void {
  session.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission));
  });
  session.setPermissionCheckHandler((_contents, permission) =>
    ALLOWED_PERMISSIONS.has(permission),
  );
  session.webRequest.onHeadersReceived((details, callback) => {
    const source = getSource();
    if (
      source.kind !== "dev-server" ||
      !isSameOrigin(details.url, source.origin)
    ) {
      callback({});
      return;
    }
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [
          devServerContentSecurityPolicy(source.origin),
        ],
      },
    });
  });
}

export function enableSandboxForAllRenderers(): void {
  app.enableSandbox();
}

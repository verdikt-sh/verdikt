import { BrowserWindow } from "electron";

const TRAFFIC_LIGHT_POSITION = { x: 16, y: 18 };
const SHOW_FALLBACK_MS = 2000;
const OFF_SCREEN_POSITION = -30_000;

export type MainWindowOptions = {
  preload: string;
  url: string;
  inactive: boolean;
  theme: {
    background(): string;
    onBackground(listener: () => void): () => void;
  };
  onShown(): void;
};

export function showWindow(
  window: Pick<
    BrowserWindow,
    "isMinimized" | "restore" | "show" | "showInactive"
  >,
  inactive: boolean,
): void {
  if (window.isMinimized()) {
    window.restore();
  }
  if (inactive) {
    window.showInactive();
  } else {
    window.show();
  }
}

export function createMainWindow(options: MainWindowOptions): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 720,
    minHeight: 480,
    show: false,
    title: "Verdikt",
    backgroundColor: options.theme.background(),
    acceptFirstMouse: true,
    ...(process.platform === "darwin"
      ? {
          titleBarStyle: "hiddenInset",
          trafficLightPosition: TRAFFIC_LIGHT_POSITION,
        }
      : { autoHideMenuBar: true }),
    ...(options.inactive
      ? {
          x: OFF_SCREEN_POSITION,
          y: OFF_SCREEN_POSITION,
          enableLargerThanScreen: true,
        }
      : {}),
    webPreferences: {
      backgroundThrottling: !options.inactive,
      preload: options.preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
      v8CacheOptions: "bypassHeatCheck",
    },
  });

  let shown = false;
  const show = (): void => {
    if (shown || window.isDestroyed()) {
      return;
    }
    shown = true;
    showWindow(window, options.inactive);
    options.onShown();
  };
  window.once("ready-to-show", show);
  window.once(
    "closed",
    options.theme.onBackground(() =>
      window.setBackgroundColor(options.theme.background()),
    ),
  );
  setTimeout(show, SHOW_FALLBACK_MS).unref();

  window.loadURL(options.url).catch(() => undefined);
  return window;
}

import { readFile, rename, writeFile } from "node:fs/promises";

import {
  backgroundOf,
  DEFAULT_HOST_THEME,
  type HostTheme,
  readHostTheme,
} from "@repo/host/host-protocol";
import type { Logger } from "@repo/logging/logger";
import { nativeTheme } from "electron";

export type ThemeSourceOptions = {
  file: string;
  deadlineMs: number;
  logger: Logger;
};

function themeIn(text: string): HostTheme | null {
  try {
    const stored: unknown = JSON.parse(text);
    const read = (name: string): unknown => Reflect.get(Object(stored), name);
    return readHostTheme({
      mode: read("theme"),
      lightTheme: read("lightTheme"),
      darkTheme: read("darkTheme"),
    });
  } catch {
    return null;
  }
}

function storedText({ mode, lightTheme, darkTheme }: HostTheme): string {
  return JSON.stringify({ theme: mode, lightTheme, darkTheme });
}

function isSame(one: HostTheme, other: HostTheme | null): boolean {
  return other !== null && storedText(one) === storedText(other);
}

function isAbsent(error: unknown): boolean {
  return error instanceof Error && Reflect.get(error, "code") === "ENOENT";
}

export class ThemeSource {
  private shown: HostTheme = DEFAULT_HOST_THEME;
  private knownOnDisk: HostTheme | null = null;
  private readonly backgroundListeners = new Set<() => void>();
  private applied = false;
  private writing: Promise<void> = Promise.resolve();

  public constructor(private readonly options: ThemeSourceOptions) {}

  public async restore(): Promise<void> {
    const stored = await this.read();
    if (stored !== null) {
      this.knownOnDisk ??= stored;
    }
    if (!this.applied) {
      this.set(stored ?? DEFAULT_HOST_THEME);
    }
  }

  public apply(theme: HostTheme): void {
    this.applied = true;
    if (!isSame(theme, this.shown)) {
      this.set(theme);
    }
    if (isSame(theme, this.knownOnDisk)) {
      return;
    }
    this.knownOnDisk = theme;
    this.writing = this.writing.then(() => this.write(theme));
  }

  public current(): HostTheme {
    return this.shown;
  }

  public background(): string {
    const { lightTheme, darkTheme } = this.shown;
    return backgroundOf(
      nativeTheme.shouldUseDarkColors ? darkTheme : lightTheme,
    );
  }

  public onBackground(listener: () => void): () => void {
    this.backgroundListeners.add(listener);
    nativeTheme.on("updated", listener);
    return () => {
      this.backgroundListeners.delete(listener);
      nativeTheme.off("updated", listener);
    };
  }

  public written(): Promise<void> {
    return this.writing;
  }

  private set(theme: HostTheme): void {
    this.shown = theme;
    if (nativeTheme.themeSource !== theme.mode) {
      nativeTheme.themeSource = theme.mode;
    }
    for (const listener of this.backgroundListeners) {
      listener();
    }
  }

  private async read(): Promise<HostTheme | null> {
    const { file, deadlineMs, logger } = this.options;
    const deadline = Promise.withResolvers<null>();
    const timer = setTimeout(() => deadline.resolve(null), deadlineMs);
    timer.unref();
    try {
      const text = await Promise.race([
        readFile(file, "utf8"),
        deadline.promise,
      ]);
      if (text === null) {
        logger.warn(
          "boot config too slow to read, the theme follows the system",
          {
            deadlineMs,
          },
        );
        return null;
      }
      const theme = themeIn(text);
      if (theme === null) {
        logger.warn("boot config unreadable, the theme follows the system");
      }
      return theme;
    } catch (error) {
      if (isAbsent(error)) {
        return DEFAULT_HOST_THEME;
      }
      logger.warn("boot config unreadable, the theme follows the system", {
        err: error,
      });
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private async write(theme: HostTheme): Promise<void> {
    const { file, logger } = this.options;
    const temporary = `${file}.tmp`;
    try {
      await writeFile(temporary, storedText(theme));
      await rename(temporary, file);
    } catch (error) {
      logger.error("boot config could not be written", { err: error });
    }
  }
}

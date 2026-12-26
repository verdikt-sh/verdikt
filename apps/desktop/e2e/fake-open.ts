import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { expect, type Page } from "@playwright/test";

const EXECUTABLE = 0o755;

const EDITOR_URL = "verdikt-app://app/settings/open-in";

export type FakeOpen = {
  env: Record<string, string>;
  folder: string;
  calls: () => string[][];
  failNext: () => void;
};

function quoted(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function lines(file: string): string[] {
  return existsSync(file)
    ? readFileSync(file, "utf8").split("\n").filter(Boolean)
    : [];
}

export const FILE_MANAGER = process.platform === "linux" ? "Files" : "Finder";

const FAKE_OPEN_FOLDER = "fake-open";
const LINUX_APP_PROGRAMS = [
  "zed",
  "cursor",
  "code",
  "idea",
  "webstorm",
  "ptyxis",
  "gnome-terminal",
  "konsole",
  "ghostty",
  "kitty",
  "alacritty",
  "wezterm",
];

type Recorded = { calls: string; failure: string };

function recordedIn(directory: string): Recorded {
  return {
    calls: join(directory, "open-calls.ndjson"),
    failure: join(directory, "open-fails-next"),
  };
}

function writeRecorder(script: string, { calls, failure }: Recorded): void {
  writeFileSync(
    script,
    [
      "#!/bin/sh",
      'if [ "$1" = "--warm-up" ]; then exit 0; fi',
      `${quoted(process.execPath)} -e 'process.stdout.write(JSON.stringify(process.argv.slice(1)) + "\\n")' -- "$@" >> ${quoted(calls)}`,
      `if [ -e ${quoted(failure)} ]; then rm -f ${quoted(failure)}; echo 'LSCopyApplicationURLsForBundleIdentifier() failed' >&2; exit 1; fi`,
      "exit 0",
      "",
    ].join("\n"),
  );
  chmodSync(script, EXECUTABLE);
}

export function shadowLinuxApps(
  outputFolder: string,
  env: Record<string, string>,
): void {
  if (process.platform !== "linux") {
    return;
  }
  const directory = join(outputFolder, FAKE_OPEN_FOLDER);
  const programs = join(directory, "bin");
  mkdirSync(programs, { recursive: true });
  const recorded = recordedIn(directory);
  for (const program of [...LINUX_APP_PROGRAMS, "xdg-open"]) {
    writeRecorder(join(programs, program), recorded);
  }
  env.PATH = `${programs}:${env.PATH ?? ""}`;
  env.VERDIKT_OPEN_BIN ??= join(programs, "xdg-open");
}

export function terminalPathOf(call: readonly string[] | undefined): string {
  if (process.platform === "linux") {
    expect(call?.[0]).toBe("--new-window");
    return call?.[1]?.replace(/^--working-directory=/u, "") ?? "";
  }
  expect(call?.slice(0, 2)).toEqual(["-b", "com.apple.Terminal"]);
  return call?.[2] ?? "";
}

export function installFakeOpen(directory: string): FakeOpen {
  mkdirSync(directory, { recursive: true });
  const script = join(directory, "open");
  const recorded = recordedIn(directory);
  writeRecorder(script, recorded);
  execFileSync(script, ["--warm-up"], { stdio: "ignore" });
  return {
    env: { VERDIKT_OPEN_BIN: script, SHELL: "/bin/sh" },
    folder: directory,
    calls: () =>
      lines(recorded.calls).map((line) => {
        const parsed: unknown = JSON.parse(line);
        return Array.isArray(parsed) ? parsed.map(String) : [];
      }),
    failNext: () => {
      writeFileSync(recorded.failure, "");
    },
  };
}

export function installArgumentProbe(directory: string): {
  script: string;
  received: () => string[] | null;
} {
  mkdirSync(directory, { recursive: true });
  const script = join(directory, "probe.sh");
  const received = join(directory, "probe-received.ndjson");
  writeFileSync(
    script,
    `${quoted(process.execPath)} -e 'process.stdout.write(JSON.stringify(process.argv.slice(1)) + "\\n")' -- "$@" > ${quoted(received)}\n`,
  );
  return {
    script,
    received: () => {
      const [line] = lines(received);
      if (line === undefined) {
        return null;
      }
      const parsed: unknown = JSON.parse(line);
      return Array.isArray(parsed) ? parsed.map(String) : null;
    },
  };
}

function openInList(page: Page) {
  return page.getByRole("list", { name: "Open in" });
}

async function savedPosition(page: Page, label: string): Promise<number> {
  await page.goto(EDITOR_URL);
  const handles = openInList(page).getByRole("button", { name: /^Move / });
  await expect(handles.first()).toBeVisible();
  const labels = await handles.evaluateAll((found) =>
    found.map((handle) => handle.getAttribute("aria-label")),
  );
  return labels.indexOf(label);
}

export async function putFirst(page: Page, name: string): Promise<void> {
  const label = `Move ${name}`;
  await expect(async () => {
    const position = await savedPosition(page, label);
    expect(position).toBeGreaterThanOrEqual(0);
    if (position > 0) {
      await openInList(page)
        .getByRole("button", { name: label, exact: true })
        .focus();
      for (let step = 0; step < position; step += 1) {
        await page.keyboard.press("ArrowUp");
      }
    }
    expect(position).toBe(0);
  }).toPass();
}

import { spawnSync } from "node:child_process";

import { expect, test } from "@playwright/test";

import { MACOS_TAG } from "./launch-app.js";
import {
  type ClipboardItems,
  holdMachineClipboard,
  readMachineClipboard,
  releaseMachineClipboard,
  writeMachineClipboard,
} from "./machine-clipboard.js";

function item(entries: Record<string, string>): ClipboardItems[number] {
  return Object.entries(entries).map(([type, text]) => ({
    type,
    base64: Buffer.from(text).toString("base64"),
  }));
}

const DEVELOPERS: ClipboardItems = [
  item({
    "public.utf8-plain-text": "what the developer copied",
    "public.html": "<b>what the developer copied</b>",
    "com.example.private-type": "bytes of another app",
  }),
  item({ "public.utf8-plain-text": "a second item" }),
];
const A_TEST_COPY: ClipboardItems = [
  item({ "public.utf8-plain-text": "verdikt/fix-the-login-form" }),
];

function deadPid(): number {
  const child = spawnSync("/usr/bin/true");
  expect(child.pid).toBeGreaterThan(0);
  return child.pid;
}

test.describe(
  "the machine's clipboard around e2e runs",
  { tag: MACOS_TAG },
  () => {
    test.skip(
      process.platform !== "darwin",
      "the run keeps the clipboard on macOS only, the developer's machine",
    );

    test("comes back with every item and type it held once the last of two overlapping runs ends", () => {
      const claims = test.info().outputPath("claims");
      writeMachineClipboard(DEVELOPERS);

      holdMachineClipboard(claims, process.pid);
      holdMachineClipboard(claims, process.ppid);
      writeMachineClipboard(A_TEST_COPY);

      releaseMachineClipboard(claims, process.pid);
      expect(readMachineClipboard()).toEqual(A_TEST_COPY);
      releaseMachineClipboard(claims, process.ppid);
      expect(readMachineClipboard()).toEqual(DEVELOPERS);
    });

    test("is kept afresh by a run that starts after one that died without putting it back", () => {
      const claims = test.info().outputPath("claims");
      writeMachineClipboard(A_TEST_COPY);
      holdMachineClipboard(claims, deadPid());
      writeMachineClipboard(DEVELOPERS);

      holdMachineClipboard(claims, process.pid);
      writeMachineClipboard(A_TEST_COPY);
      releaseMachineClipboard(claims, process.pid);

      expect(readMachineClipboard()).toEqual(DEVELOPERS);
    });

    test("an empty clipboard comes back empty", () => {
      const claims = test.info().outputPath("claims");
      writeMachineClipboard([]);
      holdMachineClipboard(claims, process.pid);
      writeMachineClipboard(A_TEST_COPY);
      releaseMachineClipboard(claims, process.pid);

      expect(readMachineClipboard()).toEqual([]);
    });
  },
);

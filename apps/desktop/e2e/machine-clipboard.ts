import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";

export type ClipboardItems = { type: string; base64: string }[][];

const CLAIMS = `/tmp/verdikt-e2e-clipboard-${userInfo().uid}`;
const OSASCRIPT_TIMEOUT_MS = 15_000;
const LOCK_TIMEOUT_MS = 20_000;
const LOCK_POLL_MS = 50;
const KEEPS_THE_CLIPBOARD = process.platform === "darwin";

const READ = `ObjC.import("AppKit");
function run(argv) {
  const items = $.NSPasteboard.generalPasteboard.pasteboardItems;
  const kept = [];
  for (let i = 0; i < items.count; i++) {
    const item = items.objectAtIndex(i);
    const entries = [];
    for (let j = 0; j < item.types.count; j++) {
      const type = item.types.objectAtIndex(j);
      const data = item.dataForType(type);
      if (!data.isNil()) {
        entries.push({ type: type.js, base64: data.base64EncodedStringWithOptions(0).js });
      }
    }
    kept.push(entries);
  }
  $(JSON.stringify(kept)).writeToFileAtomicallyEncodingError(argv[0], true, $.NSUTF8StringEncoding, null);
}`;

const WRITE = `ObjC.import("AppKit");
function run(argv) {
  const kept = JSON.parse($.NSString.stringWithContentsOfFileEncodingError(argv[0], $.NSUTF8StringEncoding, null).js);
  const board = $.NSPasteboard.generalPasteboard;
  board.clearContents;
  const items = $.NSMutableArray.array;
  for (const entries of kept) {
    const item = $.NSPasteboardItem.alloc.init;
    for (const entry of entries) {
      item.setDataForType($.NSData.alloc.initWithBase64EncodedStringOptions(entry.base64, 0), entry.type);
    }
    items.addObject(item);
  }
  if (items.count > 0 && !board.writeObjects(items)) {
    throw new Error("the clipboard refused the items");
  }
}`;

function osascript(script: string, file: string): void {
  execFileSync("/usr/bin/osascript", ["-l", "JavaScript", "-e", script, file], {
    stdio: ["ignore", "ignore", "pipe"],
    timeout: OSASCRIPT_TIMEOUT_MS,
  });
}

function throughFile<T>(use: (file: string) => T): T {
  const folder = mkdtempSync(join(tmpdir(), "verdikt-e2e-clipboard-io-"));
  try {
    return use(join(folder, "items.json"));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export function readMachineClipboard(): ClipboardItems {
  return throughFile((file) => {
    osascript(READ, file);
    return JSON.parse(readFileSync(file, "utf8")) as ClipboardItems;
  });
}

export function writeMachineClipboard(items: ClipboardItems): void {
  throughFile((file) => {
    writeFileSync(file, JSON.stringify(items));
    osascript(WRITE, file);
  });
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function liveHolders(claims: string): number[] {
  const holders = join(claims, "holders");
  mkdirSync(holders, { recursive: true });
  return readdirSync(holders).flatMap((name) => {
    const pid = Number(name);
    if (isAlive(pid)) return [pid];
    rmSync(join(holders, name), { force: true });
    return [];
  });
}

function tookLock(lock: string): boolean {
  try {
    mkdirSync(lock);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
}

function locked<T>(claims: string, use: () => T): T {
  const lock = join(claims, "lock");
  mkdirSync(claims, { recursive: true });
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  while (!tookLock(lock)) {
    const stale =
      existsSync(lock) && Date.now() - statSync(lock).mtimeMs > LOCK_TIMEOUT_MS;
    if (stale) {
      rmSync(lock, { recursive: true, force: true });
    } else if (Date.now() > deadline) {
      throw new Error(`the clipboard's lock ${lock} stayed taken`);
    } else {
      Atomics.wait(
        new Int32Array(new SharedArrayBuffer(4)),
        0,
        0,
        LOCK_POLL_MS,
      );
    }
  }
  try {
    return use();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

export function holdMachineClipboard(
  claims = CLAIMS,
  holder = process.pid,
): void {
  if (!KEEPS_THE_CLIPBOARD) return;
  locked(claims, () => {
    if (liveHolders(claims).length === 0) {
      writeFileSync(
        join(claims, "kept.json"),
        JSON.stringify(readMachineClipboard()),
      );
    }
    writeFileSync(join(claims, "holders", String(holder)), "");
  });
}

export function releaseMachineClipboard(
  claims = CLAIMS,
  holder = process.pid,
): void {
  if (!KEEPS_THE_CLIPBOARD) return;
  locked(claims, () => {
    const mine = join(claims, "holders", String(holder));
    if (!existsSync(mine)) return;
    rmSync(mine);
    if (liveHolders(claims).length > 0) return;
    const file = join(claims, "kept.json");
    const kept = JSON.parse(readFileSync(file, "utf8")) as ClipboardItems;
    writeMachineClipboard(kept);
    rmSync(file);
  });
}

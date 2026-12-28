import { constants, type FSWatcher, watch } from "node:fs";
import { mkdir, open, readdir, rm } from "node:fs/promises";
import { join } from "node:path";

import type {
  CommandMailbox,
  CommandMailboxPort,
} from "@repo/core/modules/session/adapters/command-mailbox/command-mailbox.port";
import type { RunCommand } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";

export const REQUEST_LIMIT_BYTES = 1024 * 1024;

const OWNER_ONLY_FOLDER = 0o700;
const OWNER_ONLY_FILE = 0o600;
const LOOK_AGAIN_MS = 1000;
const REQUEST =
  /^(?<id>[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\.(?<kind>json|left)$/u;

export interface FileCommandMailboxOptions {
  folder: string;
}

interface OpenMailbox extends CommandMailbox {
  readonly run: RunCommand;
  readonly running: Map<string, AbortController>;
  readonly watcher: FSWatcher;
  readonly timer: NodeJS.Timeout;
  looking: Promise<void> | null;
  again: boolean;
  closed: boolean;
}

async function textOf(path: string): Promise<string | null> {
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ).catch(() => null);
  if (file === null) {
    return null;
  }
  try {
    if (!(await file.stat()).isFile()) {
      return null;
    }
    const buffer = Buffer.alloc(REQUEST_LIMIT_BYTES + 1);
    let bytes = 0;
    let read = -1;
    while (read !== 0 && bytes < buffer.length) {
      read = (await file.read(buffer, bytes, buffer.length - bytes)).bytesRead;
      bytes += read;
    }
    return bytes > REQUEST_LIMIT_BYTES
      ? null
      : buffer.toString("utf8", 0, bytes);
  } finally {
    await file.close();
  }
}

async function removed(path: string): Promise<boolean> {
  try {
    await rm(path, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

export class FileCommandMailboxAdapter implements CommandMailboxPort {
  private readonly mailboxes = new Map<string, OpenMailbox>();

  public constructor(private readonly options: FileCommandMailboxOptions) {}

  public async open(
    sessionId: string,
    run: RunCommand,
  ): Promise<CommandMailbox> {
    await this.close(sessionId);
    const place = {
      requestsFolder: join(this.folderOf(sessionId), "requests"),
      answersFolder: join(this.folderOf(sessionId), "answers"),
    };
    for (const folder of Object.values(place)) {
      await mkdir(folder, { recursive: true, mode: OWNER_ONLY_FOLDER });
    }
    const look = (): void => {
      this.look(mailbox);
    };
    const watcher = watch(place.requestsFolder, look);
    watcher.on("error", look);
    const mailbox: OpenMailbox = {
      ...place,
      run,
      running: new Map(),
      watcher,
      timer: setInterval(look, LOOK_AGAIN_MS),
      looking: null,
      again: false,
      closed: false,
    };
    mailbox.timer.unref();
    this.mailboxes.set(sessionId, mailbox);
    return place;
  }

  public async close(sessionId: string): Promise<void> {
    const mailbox = this.mailboxes.get(sessionId) ?? null;
    if (mailbox !== null) {
      this.mailboxes.delete(sessionId);
      mailbox.closed = true;
      mailbox.watcher.close();
      clearInterval(mailbox.timer);
      for (const left of mailbox.running.values()) {
        left.abort();
      }
      await mailbox.looking;
    }
    await rm(this.folderOf(sessionId), { recursive: true, force: true });
  }

  public async discardLeftovers(): Promise<void> {
    for (const sessionId of this.mailboxes.keys()) {
      await this.close(sessionId);
    }
    await rm(this.options.folder, { recursive: true, force: true });
  }

  private folderOf(sessionId: string): string {
    return join(this.options.folder, sessionId);
  }

  private look(mailbox: OpenMailbox): void {
    if (mailbox.closed) {
      return;
    }
    if (mailbox.looking !== null) {
      mailbox.again = true;
      return;
    }
    mailbox.looking = this.takenAll(mailbox).finally(() => {
      mailbox.looking = null;
      if (mailbox.again) {
        mailbox.again = false;
        this.look(mailbox);
      }
    });
  }

  private async takenAll(mailbox: OpenMailbox): Promise<void> {
    const names = await readdir(mailbox.requestsFolder).catch(() => []);
    for (const name of names) {
      const { id, kind } = REQUEST.exec(name)?.groups ?? {};
      if (mailbox.closed) {
        return;
      }
      if (id === undefined) {
        continue;
      }
      const path = join(mailbox.requestsFolder, name);
      if (kind === "left") {
        mailbox.running.get(id)?.abort();
        await removed(path);
        continue;
      }
      const text = await textOf(path);
      if (await removed(path)) {
        await this.answer(mailbox, { id, text: text ?? "" });
      }
    }
  }

  private async answer(
    mailbox: OpenMailbox,
    { id, text }: { id: string; text: string },
  ): Promise<void> {
    const file = await open(
      join(mailbox.answersFolder, `${id}.ndjson`),
      "wx",
      OWNER_ONLY_FILE,
    ).catch(() => null);
    if (file === null) {
      return;
    }
    const left = new AbortController();
    if (mailbox.closed) {
      left.abort();
    }
    mailbox.running.set(id, left);
    let written = Promise.resolve();
    const write = (line: string): void => {
      written = written
        .then(() => file.appendFile(`${line}\n`))
        .catch(() => {
          left.abort();
        });
    };
    const serve = async (): Promise<void> => {
      try {
        await mailbox.run({ text, write, signal: left.signal });
      } finally {
        mailbox.running.delete(id);
        await written;
        await file.close();
      }
    };
    serve().catch(() => {
      left.abort();
    });
  }
}

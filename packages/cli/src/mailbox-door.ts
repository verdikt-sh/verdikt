import { randomUUID } from "node:crypto";
import { type FileHandle, open, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";

import type { ClientDoor, DoorCall, DoorOutcome } from "@repo/cli/command-door";
import { framesIn } from "@repo/cli/frame-reader";

const LOOK_AGAIN_MS = 50;
const TAKEN_WITHIN_MS = 10_000;
const PIECE_BYTES = 64 * 1024;

export interface MailboxPlace {
  readonly requestsFolder: string;
  readonly answersFolder: string;
  readonly takenWithinMs: number | null;
}

export class MailboxDoor implements ClientDoor {
  public constructor(private readonly place: MailboxPlace) {}

  public async call({
    request,
    signal,
    heard,
  }: DoorCall): Promise<DoorOutcome> {
    const id = randomUUID();
    const asked = join(this.place.requestsFolder, `${id}.json`);
    try {
      const draft = join(this.place.requestsFolder, `${id}.part`);
      await writeFile(draft, JSON.stringify(request), { flag: "wx" });
      await rename(draft, asked);
    } catch {
      return { kind: "closed" };
    }
    const answer = await this.answered(id, signal);
    if (answer === null) {
      await rm(asked, { force: true }).catch(() => null);
      return { kind: "closed" };
    }
    try {
      for await (const frame of framesIn(this.pieces(answer, { id, signal }))) {
        await heard(frame);
        if (frame.kind === "exit") {
          return { kind: "ended" };
        }
      }
      return { kind: "cut" };
    } catch {
      return { kind: "cut" };
    } finally {
      await answer.close();
      if (signal.aborted) {
        await this.leave(id);
      }
    }
  }

  private answerOf(id: string): string {
    return join(this.place.answersFolder, `${id}.ndjson`);
  }

  private async answered(
    id: string,
    signal: AbortSignal,
  ): Promise<FileHandle | null> {
    const until = Date.now() + (this.place.takenWithinMs ?? TAKEN_WITHIN_MS);
    while (Date.now() < until && !signal.aborted) {
      const file = await open(this.answerOf(id), "r").catch(() => null);
      if (file !== null) {
        return file;
      }
      await setTimeout(LOOK_AGAIN_MS);
    }
    return null;
  }

  private async *pieces(
    file: FileHandle,
    { id, signal }: { id: string; signal: AbortSignal },
  ): AsyncGenerator<Uint8Array> {
    const buffer = Buffer.alloc(PIECE_BYTES);
    while (!signal.aborted) {
      const { bytesRead } = await file.read(buffer, 0, PIECE_BYTES, null);
      if (bytesRead > 0) {
        yield Buffer.from(buffer.subarray(0, bytesRead));
        continue;
      }
      if (await this.isGone(id)) {
        return;
      }
      await setTimeout(LOOK_AGAIN_MS);
    }
  }

  private async isGone(id: string): Promise<boolean> {
    const still = await open(this.answerOf(id), "r").catch(() => null);
    await still?.close();
    return still === null;
  }

  private async leave(id: string): Promise<void> {
    await writeFile(join(this.place.requestsFolder, `${id}.left`), "").catch(
      () => null,
    );
  }
}

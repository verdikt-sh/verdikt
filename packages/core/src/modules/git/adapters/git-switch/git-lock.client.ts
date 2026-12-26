import { type Stats } from "node:fs";
import { rm, stat } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";

import { isNotThere } from "@repo/core/libs/fs/fs-errors";

const EVERY_MS = 100;

const LOCKS = ["index.lock", "HEAD.lock"];

type Held = ReadonlyMap<string, Stats>;

export interface GitLockOptions {
  pathsOf(names: readonly string[]): Promise<string[]>;
  isGitAtWork(): Promise<boolean>;
}

async function statOf(path: string): Promise<Stats | null> {
  try {
    return await stat(path);
  } catch (error) {
    if (isNotThere(error)) {
      return null;
    }
    throw error;
  }
}

function isSame(one: Stats, other: Stats | null): boolean {
  return one.ino === other?.ino && one.mtimeMs === other.mtimeMs;
}

export class GitLockClient {
  public constructor(private readonly options: GitLockOptions) {}

  public async isHeld(waitMs: number): Promise<boolean> {
    return (await this.heldAfter(waitMs)).size > 0;
  }

  public async clear(since: Date, waitMs: number): Promise<boolean> {
    const held = await this.heldAfter(waitMs);
    if (held.size === 0) {
      return true;
    }
    const from = Math.floor(since.getTime() / 1000) * 1000;
    const isOlder = [...held.values()].some(({ mtimeMs }) => mtimeMs < from);
    if (isOlder || (await this.options.isGitAtWork())) {
      return false;
    }
    for (const [path, lock] of held) {
      const now = await statOf(path);
      if (now !== null && !isSame(lock, now)) {
        return false;
      }
      await rm(path, { force: true });
    }
    return true;
  }

  private async heldAfter(waitMs: number): Promise<Held> {
    const paths = await this.options.pathsOf(LOCKS);
    const until = performance.now() + waitMs;
    let held = await this.there(paths);
    while (held.size > 0 && performance.now() < until) {
      await sleep(EVERY_MS);
      held = await this.there(paths);
    }
    return held;
  }

  private async there(paths: readonly string[]): Promise<Held> {
    const found = new Map<string, Stats>();
    for (const path of paths) {
      const lock = await statOf(path);
      if (lock !== null) {
        found.set(path, lock);
      }
    }
    return found;
  }
}

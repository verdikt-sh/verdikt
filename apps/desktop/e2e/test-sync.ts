import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { HOST_ENV } from "@repo/host/host-protocol";
import type { UnsentElsewhere, UnsentItem } from "@repo/sdk";

type Sent = { sent: number; total: number };

export type TestUnsentItem = Pick<
  UnsentItem,
  "id" | "kind" | "rowId" | "title" | "reason" | "since"
> &
  Partial<UnsentItem>;

export type TestSyncScript = {
  upload: { again: boolean; tasks: Sent; documents: Sent } | null;
  waiting: number;
  behind: boolean;
  lastSyncedAt: string | null;
  unsent: readonly TestUnsentItem[];
  trouble: boolean;
  unsentElsewhere: readonly UnsentElsewhere[];
  live: boolean;
  restored: { orgId: string; at: string } | null;
};

export const NOTHING_TO_SEND: TestSyncScript = {
  upload: null,
  waiting: 0,
  behind: false,
  lastSyncedAt: null,
  unsent: [],
  trouble: false,
  unsentElsewhere: [],
  live: true,
  restored: null,
};

export function uploadAt(tasks: Sent, documents: Sent): TestSyncScript {
  return { ...NOTHING_TO_SEND, upload: { again: false, tasks, documents } };
}

export function sendingAgainAt(tasks: Sent, documents: Sent): TestSyncScript {
  return { ...NOTHING_TO_SEND, upload: { again: true, tasks, documents } };
}

export class TestSync {
  public readonly env: Record<string, string>;
  private readonly file: string;
  private writes = 0;

  public constructor(directory: string) {
    mkdirSync(directory, { recursive: true });
    this.file = join(directory, "test-sync.json");
    this.env = { [HOST_ENV.testSync]: this.file };
  }

  public write(script: TestSyncScript): void {
    this.writes += 1;
    const temporary = `${this.file}.${String(this.writes)}.tmp`;
    writeFileSync(temporary, JSON.stringify(script));
    renameSync(temporary, this.file);
  }
}

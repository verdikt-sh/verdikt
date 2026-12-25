import { createHash } from "node:crypto";

import type { BlobStorePort } from "~/blob-store/adapters/blob-store/blob-store.port";

interface FailedBlob {
  key: string;
  reason: string;
}

export type CopiedBlob =
  | { key: string; outcome: "copied" | "skipped" }
  | (FailedBlob & { outcome: "failed" });

export interface BlobCopyReport {
  copied: number;
  skipped: number;
  failed: FailedBlob[];
}

export interface BlobCopyStores {
  from: BlobStorePort;
  to: BlobStorePort;
}

function hashOf(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class BlobCopy {
  public constructor(private readonly stores: BlobCopyStores) {}

  public async run(
    onBlob: (blob: CopiedBlob) => void = () => undefined,
  ): Promise<BlobCopyReport> {
    const report: BlobCopyReport = { copied: 0, skipped: 0, failed: [] };
    for await (const key of this.stores.from.list()) {
      const blob = await this.copyOne(key);
      if (blob.outcome === "failed") {
        report.failed.push({ key: blob.key, reason: blob.reason });
      } else {
        report[blob.outcome] += 1;
      }
      onBlob(blob);
    }
    return report;
  }

  private async copyOne(key: string): Promise<CopiedBlob> {
    const { from, to } = this.stores;
    try {
      if (await to.has(key)) {
        return { key, outcome: "skipped" };
      }
      const bytes = await from.get(key);
      if (bytes === null) {
        return {
          key,
          outcome: "failed",
          reason: "the blob store it copies from no longer keeps it",
        };
      }
      await to.put({ key, bytes });
      const problem = await this.problemOf(key, bytes);
      return problem === null
        ? { key, outcome: "copied" }
        : {
            key,
            outcome: "failed",
            reason: `${problem}${await this.discard(key)}`,
          };
    } catch (error) {
      return { key, outcome: "failed", reason: messageOf(error) };
    }
  }

  private async problemOf(
    key: string,
    bytes: Uint8Array,
  ): Promise<string | null> {
    try {
      const kept = await this.stores.to.get(key);
      if (kept === null) {
        return "the blob store it copies into lost it once written";
      }
      return hashOf(kept) === hashOf(bytes)
        ? null
        : "the blob store it copies into gives back bytes whose hash differs";
    } catch (error) {
      return messageOf(error);
    }
  }

  private async discard(key: string): Promise<string> {
    try {
      await this.stores.to.delete(key);
      return "";
    } catch (error) {
      return `; remove this blob from it before the next run, since it could not be removed: ${messageOf(error)}`;
    }
  }
}

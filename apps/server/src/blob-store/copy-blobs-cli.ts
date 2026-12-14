import type { BlobStorePort } from "~/blob-store/adapters/blob-store/blob-store.port";
import { BLOB_STORES, isBlobStoreKind } from "~/blob-store/blob-stores";
import { BlobCopy, type CopiedBlob } from "~/blob-store/copy-blobs";

export const COPY_BLOBS_USAGE =
  "copy-blobs --from <disk:folder | gcs:bucket> --to <disk:folder | gcs:bucket>";

const PROGRESS_EVERY = 100;

export interface CopyBlobsIo {
  open: (address: string) => Promise<BlobStorePort>;
  out: (text: string) => void;
  err: (text: string) => void;
}

interface Addresses {
  from: string;
  to: string;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function addressesIn(args: string[]): Addresses | null {
  const [firstFlag, first, secondFlag, second, ...rest] = args;
  const given = new Map([
    [firstFlag, first],
    [secondFlag, second],
  ]);
  const from = given.get("--from") ?? null;
  const to = given.get("--to") ?? null;
  if (rest.length > 0 || from === null || to === null || from === to) {
    return null;
  }
  return { from, to };
}

function blobs(count: number): string {
  return `${String(count)} ${count === 1 ? "blob" : "blobs"}`;
}

export class BlobStoreAddresses {
  public async open(address: string): Promise<BlobStorePort> {
    const [kind = "", ...rest] = address.split(":");
    const place = rest.join(":");
    if (!isBlobStoreKind(kind) || place === "") {
      throw new Error(
        `${address} is no blob store: write disk:<folder> or gcs:<bucket>`,
      );
    }
    return BLOB_STORES[kind].open(place);
  }
}

export class CopyBlobsCli {
  public constructor(private readonly io: CopyBlobsIo) {}

  public async run(args: string[]): Promise<number> {
    const { io } = this;
    const addresses = addressesIn(args);
    if (addresses === null) {
      io.err(
        `Usage: node dist/cli.js ${COPY_BLOBS_USAGE}\nThe two stores differ.\n`,
      );
      return 1;
    }
    let lookedAt = 0;
    const tell = (blob: CopiedBlob): void => {
      lookedAt += 1;
      if (blob.outcome === "failed") {
        io.err(`${blob.key}: ${blob.reason}\n`);
      }
      if (lookedAt % PROGRESS_EVERY === 0) {
        io.err(`${blobs(lookedAt)} looked at…\n`);
      }
    };
    try {
      const from = await io.open(addresses.from);
      const to = await io.open(addresses.to);
      await to.ensureWritable();
      const { copied, skipped, failed } = await new BlobCopy({ from, to }).run(
        tell,
      );
      io.out(
        `${blobs(copied + skipped + failed.length)}: ${String(copied)} copied, ${String(skipped)} skipped, ${String(failed.length)} failed.\n`,
      );
      return failed.length === 0 ? 0 : 1;
    } catch (error) {
      io.err(`Could not copy the blobs: ${messageOf(error)}\n`);
      return 1;
    }
  }
}

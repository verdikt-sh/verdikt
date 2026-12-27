import { diskBlobStore } from "~/blob-store/adapters/blob-store/disk.blob-store";
import { gcsBlobStore } from "~/blob-store/adapters/blob-store/gcs.blob-store";
import { s3BlobStore } from "~/blob-store/adapters/blob-store/s3.blob-store";
import {
  type BlobStoreEntry,
  type OpenableBlobStore,
  type ReadSetting,
} from "~/blob-store/define-blob-store";

const BLOB_STORES: readonly BlobStoreEntry[] = [
  diskBlobStore,
  gcsBlobStore,
  s3BlobStore,
];

const DEFAULT_BLOB_STORE = diskBlobStore;

const CHOICE = "VERDIKT_BLOB_STORE";

function findBlobStore(kind: string): BlobStoreEntry | null {
  return BLOB_STORES.find((entry) => entry.kind === kind) ?? null;
}

export const BLOB_STORE_USAGE = `<${BLOB_STORES.map(({ kind, place }) => `${kind}:${place.name}`).join(" | ")}>`;

export class BlobStores {
  public constructor(private readonly read: ReadSetting) {}

  public validSettings(): Record<string, string> {
    const chosen = this.chosenEntry();
    this.refuseUnusedSettings(chosen);
    return { [CHOICE]: chosen.kind, ...chosen.check(this.read).settings };
  }

  public chosen(): OpenableBlobStore {
    return this.chosenEntry().check(this.read);
  }

  public at(address: string): OpenableBlobStore {
    const [kind = "", ...rest] = address.split(":");
    const place = rest.join(":");
    const entry = findBlobStore(kind);
    if (entry === null || place === "") {
      throw new Error(`${address} is no blob store: write ${BLOB_STORE_USAGE}`);
    }
    return entry.check((name) =>
      name === entry.place.setting ? place : this.read(name),
    );
  }

  private chosenEntry(): BlobStoreEntry {
    const kind = this.read(CHOICE) ?? DEFAULT_BLOB_STORE.kind;
    const entry = findBlobStore(kind);
    if (entry === null) {
      const choices = BLOB_STORES.map(
        (known) => `  ${known.kind}: ${known.label}`,
      );
      throw new Error(
        `${CHOICE} is ${kind}, which is no blob store. Set it to one of these:\n${choices.join("\n")}`,
      );
    }
    return entry;
  }

  private refuseUnusedSettings(chosen: BlobStoreEntry): void {
    for (const entry of BLOB_STORES) {
      if (entry === chosen || entry === DEFAULT_BLOB_STORE) {
        continue;
      }
      const unused = entry.settingNames.filter(
        (name) => this.read(name) !== null,
      );
      if (unused.length > 0) {
        const names = unused.join(", ");
        throw new Error(
          `The server would not use ${names}, since ${CHOICE} is ${chosen.kind}: set ${CHOICE} to ${entry.kind}, or unset ${names}.`,
        );
      }
    }
  }
}

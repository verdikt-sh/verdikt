import { useStorageStatusFeed } from "~/api/storage-status.queries";

export function StorageStatusContainer() {
  useStorageStatusFeed();

  return null;
}

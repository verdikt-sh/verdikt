import { z } from "zod";

import { defineBlobStore } from "~/blob-store/define-blob-store";

export const diskBlobStore = defineBlobStore({
  kind: "disk",
  label: "a folder of the server's disk",
  place: { setting: "VERDIKT_BLOB_DIR", name: "folder" },
  settings: z.object({
    VERDIKT_BLOB_DIR: z
      .string()
      .startsWith("/", { error: "must be an absolute path, starting with /" })
      .default("/var/lib/verdikt/blobs"),
  }),
  open: async ({ VERDIKT_BLOB_DIR: root }) => {
    const { DiskBlobStoreAdapter } = await import("./disk-blob-store.adapter");
    return new DiskBlobStoreAdapter({ root });
  },
});

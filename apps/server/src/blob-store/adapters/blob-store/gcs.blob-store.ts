import { z } from "zod";

import { defineBlobStore } from "~/blob-store/define-blob-store";

export const gcsBlobStore = defineBlobStore({
  kind: "gcs",
  label: "a Google Cloud Storage bucket",
  place: { setting: "VERDIKT_GCS_BUCKET", name: "bucket" },
  settings: z.object({
    VERDIKT_GCS_BUCKET: z.string({
      error: "set VERDIKT_GCS_BUCKET to the name of the bucket",
    }),
  }),
  open: async ({ VERDIKT_GCS_BUCKET: bucket }) => {
    const { GcsBlobStoreAdapter } = await import("./gcs-blob-store.adapter");
    return new GcsBlobStoreAdapter({ bucket });
  },
});

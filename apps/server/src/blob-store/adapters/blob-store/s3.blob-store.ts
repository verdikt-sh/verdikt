import { isReachedSafely } from "@repo/core/libs/url/safe-origin";
import { z } from "zod";

import { defineBlobStore } from "~/blob-store/define-blob-store";

function problemOfEndpoint(value: string): string | null {
  if (!URL.canParse(value)) {
    return "must be a whole address, such as https://<account>.r2.cloudflarestorage.com";
  }
  const url = new URL(value);
  if (url.username !== "" || url.password !== "") {
    return "must hold no user name or password: the keys have their own settings";
  }
  if (!isReachedSafely(url)) {
    return "must use https unless it points at localhost, 127.0.0.1 or [::1]: the blobs would travel in clear text";
  }
  return url.pathname === "/" && url.search === "" && url.hash === ""
    ? null
    : "must end at the host, with no path: the bucket goes in VERDIKT_S3_BUCKET";
}

const endpointSchema = z
  .string({
    error:
      "set it to the address of the S3 API, such as https://<account>.r2.cloudflarestorage.com",
  })
  .transform((value, context) => {
    const problem = problemOfEndpoint(value);
    if (problem !== null) {
      context.addIssue({ code: "custom", message: problem });
      return z.NEVER;
    }
    return new URL(value).origin;
  });

function wordSchema(missing: string): z.ZodString {
  return z
    .string({ error: missing })
    .regex(/^\S+$/u, { error: "must hold no space or line break" });
}

export const s3BlobStore = defineBlobStore({
  kind: "s3",
  label: "a Cloudflare R2 bucket, or any S3-compatible one",
  place: { setting: "VERDIKT_S3_BUCKET", name: "bucket" },
  settings: z.object({
    VERDIKT_S3_ENDPOINT: endpointSchema,
    VERDIKT_S3_BUCKET: z
      .string({ error: "set it to the name of the bucket" })
      .regex(/^[^\s/]+$/u, {
        error: "must be the name of the bucket alone, with no / or space",
      }),
    VERDIKT_S3_ACCESS_KEY_ID: wordSchema(
      "set it to the access key ID of the bucket's API token",
    ),
    VERDIKT_S3_SECRET_ACCESS_KEY: wordSchema(
      "set it to the secret access key of the bucket's API token",
    ),
    VERDIKT_S3_REGION: wordSchema("set it to the region of the bucket").default(
      "auto",
    ),
  }),
  open: async (settings) => {
    const { S3BlobStoreAdapter } = await import("./s3-blob-store.adapter");
    return new S3BlobStoreAdapter({
      endpoint: settings.VERDIKT_S3_ENDPOINT,
      bucket: settings.VERDIKT_S3_BUCKET,
      region: settings.VERDIKT_S3_REGION,
      accessKeyId: settings.VERDIKT_S3_ACCESS_KEY_ID,
      secretAccessKey: settings.VERDIKT_S3_SECRET_ACCESS_KEY,
    });
  },
});

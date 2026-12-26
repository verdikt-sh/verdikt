import { describe, expect, it } from "vitest";

import { validateEnvironment } from "~/server-environment";

const SERVER = {
  DATABASE_URL: "postgres://db.internal/verdikt",
  VERDIKT_PUBLIC_URL: "https://verdikt.northwind.dev",
  VERDIKT_ORGANIZATION_NAME: "Northwind",
};

const S3 = {
  VERDIKT_BLOB_STORE: "s3",
  VERDIKT_S3_ENDPOINT: "https://an-account.r2.cloudflarestorage.com",
  VERDIKT_S3_BUCKET: "northwind",
  VERDIKT_S3_ACCESS_KEY_ID: "a-key",
  VERDIKT_S3_SECRET_ACCESS_KEY: "a-secret",
};

describe("validateEnvironment", () => {
  it("keeps the settings of the blob store beside those of the server, so that an env file can hold them", () => {
    expect(validateEnvironment({ ...SERVER, ...S3 })).toMatchObject({
      ...SERVER,
      ...S3,
    });
  });

  it("refuses what the server or its blob store lacks", () => {
    expect(() => validateEnvironment(S3)).toThrow(/DATABASE_URL/);
    expect(() =>
      validateEnvironment({ ...SERVER, VERDIKT_BLOB_STORE: "s3" }),
    ).toThrow(/VERDIKT_S3_ENDPOINT/);
  });
});

import { describe, expect, it } from "vitest";

import { DiskBlobStoreAdapter } from "~/blob-store/adapters/blob-store/disk-blob-store.adapter";
import { GcsBlobStoreAdapter } from "~/blob-store/adapters/blob-store/gcs-blob-store.adapter";
import { S3BlobStoreAdapter } from "~/blob-store/adapters/blob-store/s3-blob-store.adapter";
import { BLOB_STORE_USAGE, BlobStores } from "~/blob-store/blob-stores";
import { readingFrom } from "~/blob-store/define-blob-store";

const S3 = {
  VERDIKT_S3_ENDPOINT: "https://an-account.r2.cloudflarestorage.com",
  VERDIKT_S3_BUCKET: "northwind",
  VERDIKT_S3_ACCESS_KEY_ID: "a-key",
  VERDIKT_S3_SECRET_ACCESS_KEY: "a-secret",
};

const ON_S3 = { VERDIKT_BLOB_STORE: "s3", ...S3 };

function storesIn(environment: Record<string, string>): BlobStores {
  return new BlobStores(readingFrom(environment));
}

function validSettings(
  environment: Record<string, string>,
): Record<string, string> {
  return storesIn(environment).validSettings();
}

describe("BlobStores.validSettings", () => {
  it.each([{}, { VERDIKT_BLOB_STORE: "" }, { VERDIKT_BLOB_STORE: " disk " }])(
    "keeps the blobs on disk by default: %j",
    (environment) => {
      expect(validSettings(environment)).toEqual({
        VERDIKT_BLOB_STORE: "disk",
        VERDIKT_BLOB_DIR: "/var/lib/verdikt/blobs",
      });
    },
  );

  it("reads the folder of the disk, an absolute path, and refuses a relative one", () => {
    expect(validSettings({ VERDIKT_BLOB_DIR: "/srv/blobs" })).toMatchObject({
      VERDIKT_BLOB_DIR: "/srv/blobs",
    });
    expect(() => validSettings({ VERDIKT_BLOB_DIR: "blobs" })).toThrow(
      "VERDIKT_BLOB_DIR: must be an absolute path",
    );
  });

  it("reads the settings of an S3-compatible bucket, blanks around them removed", () => {
    expect(
      validSettings({
        ...ON_S3,
        VERDIKT_S3_ENDPOINT: ` ${S3.VERDIKT_S3_ENDPOINT}/ `,
        VERDIKT_S3_REGION: "",
        VERDIKT_BLOB_DIR: "/var/lib/verdikt/blobs",
      }),
    ).toEqual({ ...ON_S3, VERDIKT_S3_REGION: "auto" });
  });

  it("names every setting of the bucket that is missing at once", () => {
    const missing = Object.keys(S3).map((name) => `${name}: set it to .*`);

    expect(() => validSettings({ VERDIKT_BLOB_STORE: "s3" })).toThrow(
      new RegExp(missing.join("\\n {2}"), "u"),
    );
  });

  it.each([{}, { VERDIKT_GCS_BUCKET: "  " }])(
    "refuses a Google Cloud Storage blob store with no bucket: %j",
    (bucket) => {
      expect(() =>
        validSettings({ VERDIKT_BLOB_STORE: "gcs", ...bucket }),
      ).toThrow(/set VERDIKT_GCS_BUCKET/);
    },
  );

  it.each([
    { environment: { VERDIKT_GCS_BUCKET: "northwind" }, needs: "gcs" },
    {
      environment: { ...ON_S3, VERDIKT_GCS_BUCKET: "northwind" },
      needs: "gcs",
    },
    { environment: { VERDIKT_S3_BUCKET: "northwind" }, needs: "s3" },
    {
      environment: { VERDIKT_BLOB_STORE: "disk", VERDIKT_S3_REGION: "auto" },
      needs: "s3",
    },
  ])(
    "refuses the settings of a bucket the server would not use: $environment",
    ({ environment, needs }) => {
      expect(() => validSettings(environment)).toThrow(
        `set VERDIKT_BLOB_STORE to ${needs}, or unset`,
      );
    },
  );

  it("refuses a blob store it does not know, and names those it knows", () => {
    expect(() => validSettings({ VERDIKT_BLOB_STORE: "r2" })).toThrow(
      /VERDIKT_BLOB_STORE is r2.*\n {2}disk: .*\n {2}gcs: .*\n {2}s3: a Cloudflare R2 bucket/u,
    );
  });

  it.each([
    ["an-account.r2.cloudflarestorage.com", "must be a whole address"],
    ["http://s3.northwind.dev", "must use https"],
    ["https://user:hunter2@s3.northwind.dev", "must hold no user name"],
    ["https://s3.northwind.dev/northwind", "must end at the host"],
    ["https://s3.northwind.dev/?token=hunter2", "must end at the host"],
  ])("refuses the endpoint %s, and does not repeat it", (endpoint, reason) => {
    let said = "";
    try {
      validSettings({ ...ON_S3, VERDIKT_S3_ENDPOINT: endpoint });
    } catch (error) {
      said = String(error);
    }

    expect(said).toContain(`VERDIKT_S3_ENDPOINT: ${reason}`);
    expect(said).not.toMatch(/hunter2|a-secret|a-key/u);
  });

  it("accepts an S3 server of this machine in clear text", () => {
    expect(
      validSettings({
        ...ON_S3,
        VERDIKT_S3_ENDPOINT: "http://localhost:7070",
      }),
    ).toMatchObject({ VERDIKT_S3_ENDPOINT: "http://localhost:7070" });
  });

  it.each(["VERDIKT_S3_ACCESS_KEY_ID", "VERDIKT_S3_SECRET_ACCESS_KEY"])(
    "refuses two keys pasted into %s, and does not repeat them",
    (name) => {
      let said = "";
      try {
        validSettings({ ...ON_S3, [name]: "a-key\nhunter2" });
      } catch (error) {
        said = String(error);
      }

      expect(said).toContain(`${name}: must hold no space or line break`);
      expect(said).not.toContain("hunter2");
    },
  );

  it("refuses a bucket name that holds a path", () => {
    expect(() => validSettings({ ...ON_S3, VERDIKT_S3_BUCKET: "a/b" })).toThrow(
      "VERDIKT_S3_BUCKET: must be the name of the bucket alone",
    );
  });
});

describe("BlobStores.chosen", () => {
  it.each([
    { environment: {}, adapter: DiskBlobStoreAdapter },
    {
      environment: { VERDIKT_BLOB_STORE: "gcs", VERDIKT_GCS_BUCKET: "a" },
      adapter: GcsBlobStoreAdapter,
    },
    { environment: ON_S3, adapter: S3BlobStoreAdapter },
  ])("opens $adapter.name", async ({ environment, adapter }) => {
    const store = storesIn(environment).chosen();

    await expect(store.open()).resolves.toBeInstanceOf(adapter);
  });
});

describe("BlobStores.at", () => {
  it.each([
    { address: "disk:/srv/a:b", adapter: DiskBlobStoreAdapter },
    { address: "gcs:northwind", adapter: GcsBlobStoreAdapter },
    { address: "s3:another-bucket", adapter: S3BlobStoreAdapter },
  ])(
    "opens $address, whatever store the server is set to",
    async ({ address, adapter }) => {
      const store = storesIn({ ...S3, VERDIKT_BLOB_STORE: "disk" }).at(address);

      await expect(store.open()).resolves.toBeInstanceOf(adapter);
    },
  );

  it("takes the place from the address, not from the setting", () => {
    expect(storesIn(S3).at("s3:another-bucket").settings).toMatchObject({
      VERDIKT_S3_BUCKET: "another-bucket",
    });
    expect(
      storesIn({ VERDIKT_BLOB_DIR: "/c" }).at("disk:/srv/a:b").settings,
    ).toEqual({ VERDIKT_BLOB_DIR: "/srv/a:b" });
  });

  it.each(["disk", "disk:", "gcs:", "s3:", "azure:northwind", "/srv/blobs"])(
    "refuses %s, which names no blob store",
    (address) => {
      expect(() => storesIn(S3).at(address)).toThrow(
        `${address} is no blob store: write ${BLOB_STORE_USAGE}`,
      );
    },
  );

  it("refuses a relative folder, and a bucket whose keys are not set", () => {
    expect(() => storesIn({}).at("disk:blobs")).toThrow(
      "must be an absolute path",
    );
    expect(() => storesIn({}).at("s3:northwind")).toThrow(
      "VERDIKT_S3_ACCESS_KEY_ID: set it to",
    );
  });
});

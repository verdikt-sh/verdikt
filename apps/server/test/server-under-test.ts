import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createORPCClient } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import type { JsonifiedClient } from "@orpc/openapi-client";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import { SERVER_API_PREFIX, serverContract } from "@repo/server-contract/index";

export type ServerClient = JsonifiedClient<
  ContractRouterClient<typeof serverContract>
>;

export const MIGRATION_LOCK_ID = "3853314791062309107";

export const ORGANIZATION_NAME = "Northwind";

let blobDir: string | null = null;

export function testBlobDir(): string {
  if (blobDir === null) {
    const created = mkdtempSync(join(tmpdir(), "verdikt-blobs-"));
    process.once("exit", () => {
      rmSync(created, { recursive: true, force: true });
    });
    blobDir = created;
  }
  return blobDir;
}

export function useServerEnvironment(
  databaseUrl: string,
  overrides: Record<string, string> = {},
): void {
  Object.assign(process.env, {
    NODE_ENV: "test",
    LOG_LEVEL: "warn",
    DATABASE_URL: databaseUrl,
    VERDIKT_PUBLIC_URL: "http://localhost:3000",
    VERDIKT_ORGANIZATION_NAME: ORGANIZATION_NAME,
    VERDIKT_BLOB_DIR: testBlobDir(),
    VERDIKT_DISK_ALERT: "off",
    ...overrides,
  });
}

export function serverClient(
  baseUrl: string,
  sessionToken: string | null = null,
): ServerClient {
  return clientSending(baseUrl, () =>
    sessionToken === null ? {} : { authorization: `Bearer ${sessionToken}` },
  );
}

export function clientFromManyAddresses(baseUrl: string): ServerClient {
  let calls = 0;
  return clientSending(baseUrl, () => {
    calls += 1;
    return { "x-forwarded-for": `10.0.1.${calls}` };
  });
}

function clientSending(
  baseUrl: string,
  headers: () => Record<string, string>,
): ServerClient {
  return createORPCClient(
    new OpenAPILink(serverContract, {
      url: `${baseUrl}${SERVER_API_PREFIX}`,
      headers,
    }),
  );
}

export function databaseUrlFor(containerUrl: string, database: string): string {
  const url = new URL(containerUrl);
  url.pathname = `/${database}`;
  return url.toString();
}

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import type { FakeSyncScriptInput } from "@repo/core/modules/sync/services/sync-session/fake-sync-session.service";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { vi } from "vitest";

export const MEMBER_PASSWORD = "correct-horse-battery";

export const CONNECT = [
  "organization",
  "connect",
  "https://verdikt.northwind.dev",
  "alex@northwind.dev",
] as const;

const TEST_SERVER = {
  answers: "ok",
  organisation: "Northwind",
  release: "9.9.9",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [
    { email: "alex@northwind.dev", password: MEMBER_PASSWORD, role: "admin" },
  ],
  links: [{ token: "invitation", kind: "invitation", invitedBy: "Marie" }],
  members: [
    {
      id: "marie",
      name: "Marie Dubois",
      email: "marie@northwind.dev",
      role: "owner",
      deviceCount: 2,
    },
    {
      id: "alex",
      name: "Alex Martin",
      email: "alex@northwind.dev",
      role: "admin",
      deviceCount: 2,
    },
    {
      id: "thomas",
      name: "Thomas Petit",
      email: "thomas@northwind.dev",
      role: "member",
      deviceCount: 2,
    },
  ],
  issues: { invitation: "k7Qm2x9RtVbA4nLp", reset: "Zp4cW8sJ1uYd6HqE" },
};

const OPEN_KEYCHAIN = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};

export interface ConnectedOptions {
  playsSync?: boolean;
  appChannel?: "dev" | "stable";
}

export interface ConnectedBed {
  readonly bed: CommandBed;
  serve(changes: object): Promise<void>;
  playSync(script: FakeSyncScriptInput): Promise<void>;
  close(): Promise<void>;
}

export async function bootBesideAServer({
  playsSync = false,
  appChannel = "dev",
}: ConnectedOptions = {}): Promise<ConnectedBed> {
  const directory = await mkdtemp(join(tmpdir(), "verdikt-command-server-"));
  const testServerFile = join(directory, "test-server.json");
  const testSyncFile = join(directory, "test-sync.json");
  const serve = (changes: object): Promise<void> =>
    writeFile(testServerFile, JSON.stringify({ ...TEST_SERVER, ...changes }));
  await serve({});
  const bed = await bootCommands({
    testServerFile,
    testSyncFile: playsSync ? testSyncFile : null,
    cipher: OPEN_KEYCHAIN,
    appChannel,
  });
  return {
    bed,
    serve,
    playSync: (script) => writeFile(testSyncFile, JSON.stringify(script)),
    close: async () => {
      await bed.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}

export function attachedOrgIdOf(bed: CommandBed): Promise<string> {
  return vi.waitFor(async () => {
    const orgId = await bed.app.get(ServerService).shownOrganisation();
    const attached = await bed.app
      .get(PreferenceService)
      .attachedOrganisations();
    if (orgId === null || !attached.has(orgId)) {
      throw new Error("no organization is attached yet");
    }
    return orgId;
  });
}

export async function bootConnected(
  options: ConnectedOptions = {},
): Promise<ConnectedBed> {
  const connected = await bootBesideAServer(options);
  await connected.bed.run([...CONNECT], { stdin: MEMBER_PASSWORD });
  return connected;
}

import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CommandBus } from "@nestjs/cqrs";
import { ConversationChunkDomainService } from "@repo/core/modules/conversation-upload/domain/services/conversation-chunk/conversation-chunk.domain-service";
import { CoreDocumentModule } from "@repo/core/modules/document/document.module";
import { InMemorySecretStoreAdapter } from "@repo/core/modules/secret-store/adapters/secret-store/in-memory-secret-store.adapter";
import {
  SECRET_STORE_PORT,
  type SecretStorePort,
} from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import { FAKE_ORGANISATION_ID } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type {
  ConversationChunkUpload,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { DisconnectCommand } from "@repo/core/modules/sync/commands/disconnect/disconnect.command";
import { SyncEngineService } from "@repo/core/modules/sync/services/sync-engine/sync-engine.service";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import {
  bootUploads,
  bytesOf,
  ChunkServer,
  UPLOAD_FILE,
  type UploadBed,
  writeUploadScript,
} from "@repo/core/test-utils/conversation-upload-testing";
import type { PortCalls } from "@repo/core/test-utils/port-calls";
import { portFailures } from "@repo/core/test-utils/port-failures";
import { ENDED } from "@repo/core/test-utils/port-orders";
import type {
  PlayedScenario,
  Sabotage,
  ServiceLaw,
  ServiceScenario,
} from "@repo/core/test-utils/service-player";
import { vi } from "vitest";

export interface UploadLeaveWorld {
  bed: UploadBed;
  directory: string;
  secrets: SecretStorePort;
  sent: number;
  sentAtTheLeave: number | null;
}

export interface UploadLeaveSeen {
  leaving: boolean;
  sentSinceTheLeave: number;
  rowsAtOnce: number | null;
  rowsLeft: number;
  onServer: number;
  written: number;
}

export interface UploadLeaveOperation {
  name: string;
  run: (world: UploadLeaveWorld) => Promise<unknown>;
}

const FIRST_BYTES = 300;
const LATER_BYTES = 200;
const SETTLING_ROUNDS = 4;

export const UPLOAD_LEAVE_LAWS: readonly ServiceLaw<UploadLeaveSeen>[] = [
  {
    id: "nothing-goes-to-an-organisation-left",
    statement:
      "once the user was told an organisation is left, no byte of a conversation is sent to it, at once or after a start",
    authority:
      'ADR-0183, Disconnect: "what still waited in its outboxes is deleted, never sent"; ADR-0112 "Nothing is sent in solo"',
    offence: ({ sentSinceTheLeave }) =>
      sentSinceTheLeave > 0 ? sentSinceTheLeave : null,
  },
  {
    id: "a-leave-forgets-its-uploads",
    statement:
      "once an organisation is left, no upload to it is kept, at once or after a start",
    authority:
      'ADR-0183 "At start too, the conversation upload module deletes what belongs to no connection, which also catches an event lost when the app quit after step 4"',
    offence: ({ leaving, rowsAtOnce, rowsLeft }) =>
      leaving && (rowsLeft > 0 || (rowsAtOnce ?? 0) > 0)
        ? { rowsAtOnce, rowsLeft }
        : null,
  },
  {
    id: "a-kept-conversation-reaches-the-server-whole",
    statement:
      "while its organisation is not left, every byte of a kept conversation is on the server once it answers again",
    authority:
      'ADR-0112 "A chunk is written down as pending before it is sent, so a send cut by the network or a stop resends the same bytes, which the server takes as already stored"',
    offence: ({ leaving, onServer, written }) =>
      leaving || onServer === written ? null : { onServer, written },
  },
];

class ShelvingServer extends ChunkServer {
  protected override putChunk(
    _session: SessionKey,
    chunk: ConversationChunkUpload,
  ): Promise<{ ok: true; value: null }> {
    this.chunks.push(chunk);
    return Promise.resolve({ ok: true, value: null });
  }
}

async function boot(
  { directory, secrets }: Pick<UploadLeaveWorld, "directory" | "secrets">,
  previous: UploadBed | null,
): Promise<UploadBed> {
  const bed = await bootUploads({
    directory,
    adapters: "fake",
    overrides: [{ provide: SECRET_STORE_PORT, useValue: secrets }],
    api:
      previous?.api ?? new ShelvingServer(join(directory, "test-server.json")),
    ...(previous === null ? {} : { files: previous.files }),
    imports: [CoreDocumentModule, CoreSyncModule.forRoot({ scriptFile: null })],
  });
  vi.spyOn(
    bed.module.get(ConversationChunkDomainService),
    "pack",
  ).mockImplementation((raw) =>
    Promise.resolve({
      gzip: raw,
      hash: createHash("sha256").update(raw).digest("hex"),
    }),
  );
  return bed;
}

async function keepMore({ bed }: UploadLeaveWorld): Promise<void> {
  bed.files.append(UPLOAD_FILE, bytesOf(LATER_BYTES, 7));
  await bed.kept();
}

async function leave(world: UploadLeaveWorld): Promise<void> {
  await world.bed.module.get(SyncEngineService).wake(null);
  await world.bed.module.get(CommandBus).execute(
    new DisconnectCommand({
      orgId: FAKE_ORGANISATION_ID,
      leavesBehind: false,
    }),
  );
  world.sentAtTheLeave = world.sent;
}

export const UPLOAD_LEAVE_OPERATIONS = {
  keep: { name: "its conversation is kept again", run: keepMore },
  leave: { name: "its organisation is left", run: leave },
  check: { name: "the server is checked", run: ({ bed }) => bed.settle() },
} satisfies Readonly<Record<string, UploadLeaveOperation>>;

async function open(): Promise<UploadLeaveWorld> {
  const directory = await mkdtemp(join(tmpdir(), "verdikt-uploads-"));
  await writeUploadScript(directory);
  const secrets = new InMemorySecretStoreAdapter({
    encrypt: (plain) => Promise.resolve(plain),
    decrypt: (cipher) => Promise.resolve(cipher),
  });
  const bed = await boot({ directory, secrets }, null);
  await bed.connect();
  await bed.module.get(SyncEngineService).wake(null);
  bed.files.write(UPLOAD_FILE, bytesOf(FIRST_BYTES));
  await bed.kept();
  return { bed, directory, secrets, sent: 0, sentAtTheLeave: null };
}

async function quiet(bed: UploadBed): Promise<void> {
  for (let round = 0; round < SETTLING_ROUNDS; round += 1) {
    await bed.settle();
  }
}

function lastByteOf({ api }: UploadBed): number {
  return Math.max(
    0,
    ...api.chunks.map(({ start, gzip }) => start + gzip.length),
  );
}

function countWhatIsSent(world: UploadLeaveWorld): void {
  const { conversationUploads } = world.bed.api;
  const put = conversationUploads.putChunk.bind(conversationUploads);
  conversationUploads.putChunk = (session, chunk) => {
    world.sent += 1;
    return put(session, chunk);
  };
}

async function startAgain(
  world: UploadLeaveWorld,
  { stopped, startAgain: resume }: PlayedScenario,
): Promise<void> {
  if (!stopped) await world.bed.module.close();
  await resume();
  const bed = await boot(world, world.bed);
  Object.assign(world, { bed });
  countWhatIsSent(world);
}

async function answersAgain({ bed }: UploadLeaveWorld): Promise<void> {
  await bed.server.checkAll();
  await bed.module.get(SyncEngineService).wake(null);
  await quiet(bed);
}

async function observe(
  world: UploadLeaveWorld,
  played: PlayedScenario,
): Promise<UploadLeaveSeen> {
  if (!played.stopped) await answersAgain(world);
  const { leave: leaving } = UPLOAD_LEAVE_OPERATIONS;
  const wasLeft = played.outcomes[leaving.name] === ENDED;
  const rowsAtOnce =
    played.stopped || !wasLeft ? null : (await world.bed.rows()).length;
  await startAgain(world, played);
  await answersAgain(world);
  const { bed, sentAtTheLeave } = world;
  const size = await bed.files.size(UPLOAD_FILE);
  return {
    leaving: wasLeft || (await bed.server.connections()).length === 0,
    sentSinceTheLeave:
      sentAtTheLeave === null ? 0 : world.sent - sentAtTheLeave,
    rowsAtOnce,
    rowsLeft: (await bed.rows()).length,
    onServer: lastByteOf(bed),
    written: size ?? 0,
  };
}

function control(ports: PortCalls, world: UploadLeaveWorld): void {
  ports.watchModule(world.bed.module);
  countWhatIsSent(world);
}

export const HEARS_NO_LEAVE: Sabotage<UploadLeaveWorld> = {
  name: "uploads that never hear of a leave",
  mode: "orders",
  laws: ["a-leave-forgets-its-uploads"],
  apply: ({ bed }) => {
    vi.spyOn(bed.repository, "deleteOfOrganisation").mockResolvedValue();
  },
};

export function uploadLeaveScenario({
  operations,
  sabotages = [],
}: {
  operations: readonly UploadLeaveOperation[];
  sabotages?: readonly Sabotage<UploadLeaveWorld>[];
}): ServiceScenario<UploadLeaveWorld, UploadLeaveSeen> {
  return {
    name: `a conversation being uploaded while ${operations.map(({ name }) => name).join(" and ")}`,
    owns: [
      "packages/core/src/modules/conversation-upload/services/conversation-upload/conversation-upload.service.ts",
      "packages/core/src/modules/sync/services/sync-leave/sync-leave.service.ts",
    ],
    laws: UPLOAD_LEAVE_LAWS,
    limits:
      "One conversation of one task, in files of a few hundred bytes, so each keep is one chunk. SQLite in one process; the file and the server are the fakes, and a chunk is not compressed, since the compression runs outside the ports. A leave that failed is judged after the next start, which takes it up again. A chunk already on its way when the leave is answered counts as sent before it. The load and the frictions are not played.",
    modes: ["orders", "faults"],
    open,
    control,
    operations: Object.fromEntries(
      operations.map(({ name, run }) => [name, run]),
    ),
    failures: portFailures,
    stops: true,
    observe,
    close: async ({ bed, directory }) => {
      await bed.module.close();
      await rm(directory, { recursive: true, force: true });
    },
    sabotages,
  };
}

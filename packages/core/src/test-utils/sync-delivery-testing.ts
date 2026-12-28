import { randomUUID } from "node:crypto";
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { DynamicModule } from "@nestjs/common";
import type { SyncTable } from "@repo/core/libs/sync/sync-table";
import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import { InMemorySecretStoreAdapter } from "@repo/core/modules/secret-store/adapters/secret-store/in-memory-secret-store.adapter";
import { FakeMutationLedger } from "@repo/core/modules/server/adapters/server-api/fake-mutation-ledger.fixture";
import {
  type PullResult,
  type PushAnswer,
  type PushBatch,
  type SyncMutation,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerUnreachableException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  SHAREABLE_DOCUMENT_DB,
  type ShareableDocumentDb,
} from "@repo/core/modules/shareable-document/database/shareable-document.tables";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import { SyncEngineService } from "@repo/core/modules/sync/services/sync-engine/sync-engine.service";
import { SyncLeaveService } from "@repo/core/modules/sync/services/sync-leave/sync-leave.service";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import type { OrganisationPull } from "@repo/core/modules/sync/services/sync-session/sync-session.types";
import { RenameTaskCommand } from "@repo/core/modules/task/commands/rename-task/rename-task.command";
import {
  TASK_DB,
  type TaskDb,
} from "@repo/core/modules/task/database/task.tables";
import {
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import {
  CONNECTED_ORGANISATION_ID,
  RecordingServer,
} from "@repo/core/test-utils/server-testing";
import {
  DATABASE_FILE,
  type Keychain,
  openDeliveryApp,
  type Outside,
  SCRIPT_FILE,
} from "@repo/core/test-utils/sync-delivery-app";
import {
  type Carrier,
  NOTHING_REACHES,
} from "@repo/core/test-utils/sync-delivery-carriers";
import {
  answering,
  COLLEAGUE_ID,
  EMAIL,
  OTHER_EMAIL,
} from "@repo/core/test-utils/sync-delivery-server";
import { fakeLockedCopiesDiskOf } from "@repo/core/test-utils/task-creation-testing";
import { sql } from "kysely";
import { vi } from "vitest";

const NORTHWIND = "https://verdikt.northwind.dev";

const CONTOSO = "https://verdikt.contoso.dev";

export const CONTOSO_ID = "0193f5a0-7c1e-7a00-8000-00000000c050";

export interface DeliveredRow {
  id: string;
  text: string;
}

export interface Pulling {
  page: number;
  reaches: (after: number) => boolean;
}

type RemoteWrite = Pick<SyncMutation, "name" | "args">;

export class SyncDeliveryBed {
  public readonly orgId = CONNECTED_ORGANISATION_ID;
  public mostInFlight = 0;
  public readonly outOfReach = new Set<string>();
  public readonly pushes: PushBatch[] = [];
  public readonly pulls: number[] = [];
  private carrier: Carrier | null = null;
  private meanwhile: (() => Promise<void>) | null = null;
  private pulling: Pulling | null = null;
  private readonly ledger = new FakeMutationLedger();
  private resumedLeave: Promise<void> = Promise.resolve();
  private savesToFail = 0;
  private failsAfterPush = false;
  private inFlight = 0;
  private owner = "";

  public constructor(
    private readonly outside: Outside,
    private app: DocumentBed,
  ) {
    this.wire(app.module);
  }

  public get core(): DocumentBed {
    return this.app;
  }

  public get server(): ServerService {
    return this.app.module.get(ServerService);
  }

  public get engine(): SyncEngineService {
    return this.app.module.get(SyncEngineService);
  }

  public async backUp(): Promise<void> {
    const backup = this.backupFile();
    await rm(backup, { force: true });
    await sql`vacuum into ${backup}`.execute(
      this.app.module.get<symbol, TaskDb>(TASK_DB),
    );
  }

  public backUpServer(): () => void {
    return this.ledger.backUp();
  }

  public restartServer(): void {
    this.ledger.restart();
  }

  public runsAnOlderServer(): void {
    this.ledger.runsAnOlderServer();
  }

  public restoreBackup(): Promise<void> {
    return this.restart(async () => {
      const database = join(this.outside.directory, DATABASE_FILE);
      await rm(`${database}-wal`, { force: true });
      await rm(`${database}-shm`, { force: true });
      await copyFile(this.backupFile(), database);
    });
  }

  public async restart(
    whileStopped: () => Promise<void> = () => Promise.resolve(),
  ): Promise<void> {
    const stopped = this.app.clock.now().getTime();
    await this.app.module.close();
    await whileStopped();
    this.app = await openDeliveryApp(this.outside, {
      onDisk: true,
      beforeInit: ({ module, clock }) => {
        clock.advance(stopped - clock.now().getTime() + 1000);
        this.wire(module);
        this.followResumedLeave(module.get(SyncLeaveService));
      },
    });
    await this.resumedLeave;
  }

  public connect(): Promise<WriteIdentity> {
    return this.connectTo(NORTHWIND, this.orgId);
  }

  public async signInAsAnotherMember(): Promise<void> {
    await this.server.connect({
      server: NORTHWIND,
      email: OTHER_EMAIL,
      password: "pw",
    });
  }

  public connectToContoso(): Promise<WriteIdentity> {
    return this.connectTo(CONTOSO, CONTOSO_ID);
  }

  public lockKeychain(locked: boolean): void {
    this.outside.keychain.locked = locked;
  }

  public holdKeychainWrites(): () => void {
    const held = Promise.withResolvers<void>();
    this.outside.keychain.held = held.promise;
    return held.resolve;
  }

  public async endSession(): Promise<void> {
    await this.server.disconnect(this.orgId);
    await this.engine.wake(null);
  }

  public async settle(): Promise<void> {
    await this.engine.wake(null);
    await this.engine.wake(null);
  }

  public pushThrough(carrier: Carrier | null): void {
    this.carrier = carrier;
  }

  public pullThrough(pulling: Pulling | null): void {
    this.pulling = pulling;
  }

  public duringNextPush(meanwhile: (() => Promise<void>) | null): void {
    this.meanwhile = meanwhile;
  }

  public failSaveAfterNextPush(fails: boolean): void {
    this.failsAfterPush = fails;
    this.savesToFail = 0;
  }

  public tick(ms = 1): void {
    this.app.clock.advance(ms);
  }

  public async createTask(task: number, title: string): Promise<void> {
    await this.app.createTask({ index: task, title, orgId: this.orgId });
  }

  public titlesOn(orgId: string): string[] {
    return this.ledger
      .rowsOf(orgId, "task")
      .map(({ title }) => String(title))
      .toSorted((a, b) => a.localeCompare(b));
  }

  public async rename(task: number, title: string): Promise<void> {
    await this.app.commands.execute(
      new RenameTaskCommand({ taskId: documentTaskId(task), title }),
    );
  }

  public onServer(): DeliveredRow[] {
    return this.ledger
      .rowsOf(this.orgId, "task")
      .map(({ id, title }) => ({ id: String(id), text: String(title) }))
      .toSorted((a, b) => a.id.localeCompare(b.id));
  }

  public ownersOnServer(table: SyncTable): Record<string, string> {
    return Object.fromEntries(
      this.ledger
        .rowsOf(this.orgId, table)
        .map(({ id, owner }) => [String(id), String(owner)]),
    );
  }

  public writeAsAColleague(writes: readonly RemoteWrite[]): void {
    this.writeAs(COLLEAGUE_ID, writes);
    this.poke();
  }

  public writeOnAnotherDevice(writes: readonly RemoteWrite[]): void {
    this.writeAs(this.owner, writes);
    this.poke();
  }

  public letManageLabels(): void {
    this.ledger.labelManagers.add(this.owner);
  }

  public resolveAsAColleague(threadId: string): void {
    const at = this.app.clock.now().toISOString();
    this.writeAs(COLLEAGUE_ID, [
      {
        name: "commentThread.resolve",
        args: { id: threadId, resolvedAt: at, updatedAt: at },
      },
    ]);
  }

  public renameOnAnotherDevice(task: number, title: string): void {
    const id = documentTaskId(task);
    const row = this.ledger
      .rowsOf(this.orgId, "task")
      .find((held) => held.id === id);
    if (row === undefined) throw new Error(`no task ${id} on the server`);
    const { owner, ...args } = row;
    const updatedAt = this.app.clock.now().toISOString();
    this.writeAs(String(owner), [
      { name: "task.save", args: { ...args, id, title, updatedAt } },
    ]);
    this.poke();
  }

  public rowsOnServer(table: SyncTable): Readonly<Record<string, unknown>>[] {
    return this.ledger.rowsOf(this.orgId, table);
  }

  public resolvedOnServer(): string[] {
    return this.ledger
      .rowsOf(this.orgId, "comment_thread")
      .filter(({ resolvedAt }) => (resolvedAt ?? null) !== null)
      .map(({ id }) => String(id));
  }

  public commentsOnServer(): string[] {
    return this.ledger
      .rowsOf(this.orgId, "comment")
      .map(({ id }) => String(id))
      .toSorted((a, b) => a.localeCompare(b));
  }

  public threadsOnServer(): string[] {
    return this.ledger
      .rowsOf(this.orgId, "comment_thread")
      .map(({ id }) => String(id));
  }

  public documentsOnServer(): { name: string; deleted: boolean }[] {
    return this.ledger.rowsOf(this.orgId, "document").map((row) => ({
      name: String(row.path).split("/").at(-1) ?? "",
      deleted: row.deletedAt !== null,
    }));
  }

  public contentHashOnServer(name: string): string | null {
    const row = this.ledger
      .rowsOf(this.orgId, "document")
      .find(({ path }) => String(path).endsWith(`/${name}`));
    return row === undefined ? null : String(row.contentHash);
  }

  public async storeDocumentsUnder(owner: string): Promise<void> {
    await this.app.module
      .get<symbol, ShareableDocumentDb>(SHAREABLE_DOCUMENT_DB)
      .updateTable("document")
      .set({ owner })
      .execute();
  }

  public async onDevice(): Promise<DeliveredRow[]> {
    const tasks = await this.app.module
      .get<symbol, TaskDb>(TASK_DB)
      .selectFrom("task")
      .select(["id", "title as text"])
      .where("org_id", "=", this.orgId)
      .execute();
    return tasks.toSorted((a, b) => a.id.localeCompare(b.id));
  }

  public async close(): Promise<void> {
    await this.app.module.close();
    await rm(this.outside.directory, { recursive: true, force: true });
  }

  private backupFile(): string {
    return join(this.outside.directory, `${DATABASE_FILE}.bak`);
  }

  private writeAs(owner: string, writes: readonly RemoteWrite[]): void {
    this.ledger.push({
      orgId: this.orgId,
      owner,
      batch: {
        clientId: randomUUID(),
        mutations: writes.map((write, index) => ({ ...write, id: index + 1 })),
      },
    });
  }

  private poke(): void {
    const { reached } = this.ledger.pull(this.orgId, {
      after: 0,
      limit: 1,
    });
    this.app.module.get(SyncPokeService).announced(this.orgId, reached);
  }

  private async connectTo(
    server: string,
    orgId: string,
  ): Promise<WriteIdentity> {
    await this.server.connect({ server, email: EMAIL, password: "pw" });
    this.owner = (await this.server.membership(orgId))?.memberId ?? "";
    await this.engine.wake(null);
    return { orgId, owner: this.owner };
  }

  private pull({ orgId, window }: OrganisationPull): Promise<PullResult> {
    this.pulls.push(window.after);
    if (
      this.outOfReach.has(orgId) ||
      this.pulling?.reaches(window.after) === false
    ) {
      return Promise.reject(new ServerUnreachableException("down"));
    }
    return Promise.resolve(
      this.ledger.pull(orgId, {
        ...window,
        limit: this.pulling?.page ?? window.limit,
      }),
    );
  }

  private async carry(orgId: string, batch: PushBatch): Promise<PushAnswer> {
    const { owner } = this;
    const deliver = (sent: PushBatch): PushAnswer =>
      this.ledger.push({ orgId, owner, batch: sent });
    if (this.outOfReach.has(orgId)) {
      return NOTHING_REACHES(batch, deliver);
    }
    this.pushes.push(batch);
    this.inFlight += 1;
    this.mostInFlight = Math.max(this.mostInFlight, this.inFlight);
    try {
      return this.carrier === null
        ? deliver(batch)
        : await this.carrier(batch, deliver);
    } finally {
      const meanwhile = this.meanwhile;
      this.meanwhile = null;
      await meanwhile?.();
      this.inFlight -= 1;
      if (this.failsAfterPush) {
        this.failsAfterPush = false;
        this.savesToFail = 1;
      }
    }
  }

  private followResumedLeave(leaves: SyncLeaveService): void {
    const resume = leaves.resume.bind(leaves);
    vi.spyOn(leaves, "resume").mockImplementation(() => {
      this.resumedLeave = resume();
      return this.resumedLeave;
    });
  }

  private wire(module: DocumentBed["module"]): void {
    const server = module.get(ServerService);
    const organisations = module.get<symbol, SyncOrganisationRepositoryPort>(
      SYNC_ORGANISATION_REPOSITORY,
    );
    const save = organisations.save.bind(organisations);
    vi.spyOn(organisations, "save").mockImplementation((saved) => {
      if (this.savesToFail === 0) return save(saved);
      this.savesToFail -= 1;
      return Promise.reject(new Error("the disk is full"));
    });
    vi.spyOn(server, "pushMutations").mockImplementation(({ orgId, batch }) =>
      this.carry(orgId, batch),
    );
    vi.spyOn(server, "pullChanges").mockImplementation((input) =>
      this.pull(input),
    );
  }
}

export async function bootSyncDelivery({
  restarts,
  keepsDisk = false,
  features = [],
  imports = [],
}: {
  restarts: boolean;
  keepsDisk?: boolean;
  features?: readonly string[];
  imports?: readonly DynamicModule[];
}): Promise<SyncDeliveryBed> {
  const directory = await mkdtemp(join(tmpdir(), "verdikt-delivery-"));
  const scriptFile = join(directory, SCRIPT_FILE);
  await writeFile(scriptFile, answering("ok", features));
  const api = new RecordingServer(scriptFile);
  api.organisations.set(CONTOSO, {
    organisationId: CONTOSO_ID,
    organisation: "Contoso",
  });
  const keychain: Keychain = { locked: false, held: null };
  const outside: Outside = {
    directory,
    imports,
    keychain,
    secrets: new InMemorySecretStoreAdapter({
      encrypt: async (plain) => {
        await keychain.held;
        return keychain.locked ? null : plain;
      },
      decrypt: (cipher) => Promise.resolve(keychain.locked ? null : cipher),
    }),
    api,
    features,
    machine: null,
  };
  const app = await openDeliveryApp(outside, { onDisk: restarts });
  if (keepsDisk) {
    outside.machine = {
      git: app.git,
      disk: app.disk,
      copies: fakeLockedCopiesDiskOf(app.module),
    };
  }
  return new SyncDeliveryBed(outside, app);
}

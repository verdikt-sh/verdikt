import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { TestingModule } from "@nestjs/testing";
import type { FakeClockAdapter } from "@repo/core/modules/clock/adapters/clock/fake-clock.adapter";
import {
  CONVERSATION_FILE_PORT,
  type FileSpan,
} from "@repo/core/modules/conversation-upload/adapters/conversation-file/conversation-file.port";
import { InMemoryConversationFileAdapter } from "@repo/core/modules/conversation-upload/adapters/conversation-file/in-memory-conversation-file.adapter";
import { CoreConversationUploadModule } from "@repo/core/modules/conversation-upload/conversation-upload.module";
import {
  CONVERSATION_UPLOAD_REPOSITORY,
  type ConversationUploadRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository.port";
import type { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import { ConversationUploadService } from "@repo/core/modules/conversation-upload/services/conversation-upload/conversation-upload.service";
import { SqliteDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";
import type { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import type { SecretCipher } from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import { FakeConversationUploads } from "@repo/core/modules/server/adapters/server-api/fake-conversation-uploads.fixture";
import {
  FAKE_ORGANISATION_ID,
  type FakeServerScriptInput,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import {
  type ConversationChunkUpload,
  type DeleteConversationCopiesRefusal,
  type PutConversationChunkRefusal,
  SERVER_API_PORT,
  type ServerAnswer,
  type ServerConversationUploadsPort,
  type SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { ConversationKeptEvent } from "@repo/core/modules/session/domain/session/conversation-kept.event";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  RecordingServer,
  withoutComputerName,
} from "@repo/core/test-utils/server-testing";
import {
  bootTaskCreation,
  firstSessionIdOf,
  firstSessionOf,
  type TaskCreationBedOptions,
} from "@repo/core/test-utils/task-creation-testing";

export const MIB = 1024 * 1024;

export const UPLOAD_TASK = "0190a3c2-7b1e-7c00-8000-0000000000d1";

export const UPLOAD_SESSION = "0190a3c2-7b1e-7c00-9000-0000000000b1";

export const UPLOAD_CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";

export const UPLOAD_FILE = "/conversations/4b1f6c1e.jsonl";

export const NORTHWIND_SERVER = "https://verdikt.northwind.dev";

const UPLOAD_REPO = "/code/platform";

const ACCOUNTS = [
  { email: "alex@northwind.dev", password: "correct-horse", role: "member" },
  { email: "sam@northwind.dev", password: "battery-staple", role: "member" },
] as const;

const SCRIPT: FakeServerScriptInput = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  features: ["conversations"],
  accounts: [...ACCOUNTS],
};

type DeletionAnswer = ServerAnswer<null, DeleteConversationCopiesRefusal>;

type ChunkAnswer = ServerAnswer<null, PutConversationChunkRefusal>;

export class ChunkServer extends RecordingServer {
  public readonly chunks: ConversationChunkUpload[] = [];
  public readonly origins: string[] = [];
  public readonly answers = new Map<number, ChunkAnswer>();
  public readonly deletions: string[] = [];
  public readonly deletionAnswers: DeletionAnswer[] = [];
  public readonly sent: string[] = [];
  public readonly deletionOrigins: string[] = [];
  public cutAfterDeletion: (() => Promise<void>) | null = null;
  public mostInFlight = 0;
  private inFlight = 0;
  private gate: Promise<void> | null = null;
  private deletionGate: Promise<void> | null = null;

  private readonly shelved = new FakeConversationUploads(
    this.conversations,
    (key) => this.member(key),
  );
  public override readonly conversationUploads: ServerConversationUploadsPort =
    {
      putChunk: (session, chunk) => this.putChunk(session, chunk),
      deleteCopies: (session, taskId) => this.deleteCopies(session, taskId),
    };

  public holdChunk(): () => void {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    this.gate = promise;
    return () => resolve(undefined);
  }

  public holdDeletion(): () => void {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    this.deletionGate = promise;
    return () => resolve(undefined);
  }

  private async deleteCopies(
    session: SessionKey,
    taskId: string,
  ): Promise<DeletionAnswer> {
    this.deletions.push(taskId);
    this.deletionOrigins.push(session.origin);
    this.sent.push(`delete ${taskId}`);
    const gate = this.deletionGate;
    this.deletionGate = null;
    await gate;
    const answer =
      this.deletionAnswers.shift() ??
      (await this.shelved.deleteCopies(session, taskId));
    const cut = this.cutAfterDeletion;
    this.cutAfterDeletion = null;
    await cut?.();
    return cut === null ? answer : { ok: false, failure: "unreachable" };
  }

  protected async putChunk(
    session: SessionKey,
    chunk: ConversationChunkUpload,
  ): Promise<ChunkAnswer> {
    const index = this.chunks.push(chunk) - 1;
    this.origins.push(session.origin);
    this.sent.push(`chunk ${chunk.taskId}`);
    this.inFlight += 1;
    this.mostInFlight = Math.max(this.mostInFlight, this.inFlight);
    try {
      const gate = this.gate;
      this.gate = null;
      await gate;
      return (
        this.answers.get(index) ?? (await this.shelved.putChunk(session, chunk))
      );
    } finally {
      this.inFlight -= 1;
    }
  }
}

export class SizedConversationFile extends InMemoryConversationFileAdapter {
  public sizes = 0;
  private readonly pretended = new Map<string, number>();
  private readonly unreadable = new Map<string, Error>();
  private readonly cut = new Set<string>();

  public pretend(file: string, size: number): void {
    this.pretended.set(file, size);
  }

  public refuse(file: string, error: Error): void {
    this.unreadable.set(file, error);
  }

  public readShort(file: string): void {
    this.cut.add(file);
  }

  public override size(file: string): Promise<number | null> {
    this.sizes += 1;
    const error = this.unreadable.get(file);
    if (error !== undefined) {
      return Promise.reject(error);
    }
    const pretended = this.pretended.get(file);
    return pretended === undefined
      ? super.size(file)
      : Promise.resolve(pretended);
  }

  public override async read(
    file: string,
    span: FileSpan,
  ): Promise<Uint8Array> {
    const bytes = await super.read(file, span);
    return this.cut.has(file) ? bytes.subarray(0, bytes.length - 1) : bytes;
  }
}

export function bytesOf(length: number, seed = 0): Uint8Array {
  const bytes = new Uint8Array(length);
  for (let index = 0; index < length; index += 1) {
    bytes[index] = (index * 31 + seed) % 251;
  }
  return bytes;
}

export interface UploadBed {
  module: TestingModule;
  logger: FakeLoggerAdapter;
  clock: FakeClockAdapter;
  repository: ConversationUploadRepositoryPort;
  server: ServerService;
  api: ChunkServer;
  files: SizedConversationFile;
  uploads: ConversationUploadService;
  rows: () => Promise<ConversationUploadAggregate[]>;
  script: (changes: Partial<FakeServerScriptInput>) => Promise<void>;
  connect: (email?: string, server?: string) => Promise<void>;
  task: (taskId: string, orgId: string | null) => Promise<void>;
  converse: (input: { taskId: string; file: string }) => Promise<string>;
  move: (input: { taskId: string; orgId: string }) => Promise<void>;
  withdraw: (taskId: string) => Promise<void>;
  kept: (file?: string, conversationId?: string) => Promise<void>;
  keptOn: (input: {
    taskId: string;
    file: string;
    conversationId: string;
  }) => Promise<void>;
  settle: () => Promise<void>;
}

export async function writeUploadScript(
  directory: string,
  changes: Partial<FakeServerScriptInput> = {},
): Promise<void> {
  await writeFile(
    join(directory, "test-server.json"),
    JSON.stringify({ ...SCRIPT, ...changes }),
  );
}

const PLAIN_CIPHER: SecretCipher = {
  encrypt: (plain: string) => Promise.resolve<string | null>(plain),
  decrypt: (cipher: string) => Promise.resolve<string | null>(cipher),
};

export function cipherLockedOn(text: string): SecretCipher {
  return {
    ...PLAIN_CIPHER,
    decrypt: (cipher: string) =>
      Promise.resolve(cipher.includes(text) ? null : cipher),
  };
}

export const REKEYED_CIPHER: SecretCipher = {
  encrypt: (plain: string) => Promise.resolve<string | null>(`new:${plain}`),
  decrypt: (cipher: string) =>
    Promise.resolve<string | null>(
      cipher.startsWith("new:") ? cipher.slice(4) : null,
    ),
};

type BedImports = NonNullable<TaskCreationBedOptions["imports"]>;

function quietSyncUnlessGiven(imports: BedImports): BedImports {
  const given = imports.some(
    (imported) => "module" in imported && imported.module === CoreSyncModule,
  );
  const quiet = {
    returnedTasksInOrganisationAgain: () => Promise.resolve([]),
    tasksWithCopiesToDelete: () => Promise.resolve([]),
    isAttached: () => Promise.resolve(false),
  };
  return given
    ? []
    : [
        {
          module: class QuietSyncModule {},
          global: true,
          providers: [{ provide: SyncService, useValue: quiet }],
          exports: [SyncService],
        },
      ];
}

export async function bootUploads({
  directory,
  api,
  files,
  cipher = PLAIN_CIPHER,
  imports = [],
  adapters = "native",
  overrides = [],
}: {
  directory: string;
  api?: ChunkServer;
  files?: SizedConversationFile;
  cipher?: typeof PLAIN_CIPHER;
  imports?: BedImports;
  adapters?: "native" | "fake";
  overrides?: NonNullable<TaskCreationBedOptions["overrides"]>;
}): Promise<UploadBed> {
  const scriptFile = join(directory, "test-server.json");
  const server = api ?? new ChunkServer(scriptFile);
  const conversationFiles = files ?? new SizedConversationFile();
  const { module, logger, clock, commands, addRepo } = await bootTaskCreation({
    dialect: new SqliteDatabaseDialectAdapter({
      filename: join(directory, "app.db"),
    }),
    env: {
      VERDIKT_HOST_ADAPTERS: adapters,
      VERDIKT_APP_VERSION: "0.1.0",
      VERDIKT_DB_PATH: join(directory, "app.db"),
    },
    imports: [
      CoreSecretStoreModule.forRoot({ cipher }),
      CoreServerModule.forRoot({ scriptFile }),
      ...quietSyncUnlessGiven(imports),
      CoreConversationUploadModule,
      ...imports,
    ],
    overrides: [
      { provide: SERVER_API_PORT, useValue: server },
      { provide: CONVERSATION_FILE_PORT, useValue: conversationFiles },
      ...withoutComputerName(),
      ...overrides,
    ],
  });
  const uploads = module.get(ConversationUploadService);
  const service = module.get(ServerService);
  const settle = () =>
    uploads.handle(new ServerCheckedEvent(FAKE_ORGANISATION_ID));
  const repository = module.get<symbol, ConversationUploadRepositoryPort>(
    CONVERSATION_UPLOAD_REPOSITORY,
  );
  const tasks = module.get(TaskService);
  let repo: Promise<string> | null = null;
  const task = async (taskId: string, orgId: string | null) => {
    if ((await tasks.ownerOf(taskId)) !== null) {
      return;
    }
    const membership = orgId === null ? null : await service.membership(orgId);
    if (membership !== null) {
      await module.get(PreferenceService).attachOrganisation({
        orgId: membership.organisationId,
        owner: membership.memberId,
      });
    }
    repo ??= addRepo({ root: UPLOAD_REPO, userName: "Ada Lovelace" }).then(
      ({ id }) => id,
    );
    const repoId = await repo;
    await commands.execute(
      new CreateTaskCommand({
        labels: [],
        withoutTools: [],
        askToolsOf: [],
        stepsAgent: null,
        startRef: null,
        inputs: null,
        from: "base",
        orgId,
        id: taskId,
        prompt: "Fix the login",
        repoId,
        session: firstSessionOf(taskId),
      }),
    );
  };
  const sessions = module.get<symbol, SessionRepositoryPort>(
    SESSION_REPOSITORY,
  );
  const converse = async ({
    taskId,
    file,
  }: {
    taskId: string;
    file: string;
  }): Promise<string> => {
    const session = await sessions.getById(firstSessionIdOf(taskId));
    if (session === null) {
      throw new Error(`no session for task ${taskId}`);
    }
    session.locate(file, clock.now());
    await sessions.save(session);
    return session.conversationId;
  };
  return {
    module,
    logger,
    clock,
    repository,
    server: service,
    api: server,
    files: conversationFiles,
    uploads,
    rows: () => repository.findAll(),
    script: (changes) => writeUploadScript(directory, changes),
    connect: async (
      email = "alex@northwind.dev",
      origin = NORTHWIND_SERVER,
    ) => {
      const account = ACCOUNTS.find((each) => each.email === email);
      const { orgId } = await service.connect({
        server: origin,
        email,
        password: account?.password ?? "",
      });
      await service.check(orgId);
      await task(UPLOAD_TASK, orgId);
      await settle();
    },
    task,
    converse,
    move: ({ taskId, orgId }) => tasks.moveToOrganisation({ taskId, orgId }),
    withdraw: async (taskId) =>
      tasks.returnToPersonal({
        orgId: FAKE_ORGANISATION_ID,
        taskIds: [taskId],
        to: await module.get(PreferenceService).localIdentity(clock.now()),
      }),
    kept: (file = UPLOAD_FILE, conversationId = UPLOAD_CONVERSATION) =>
      uploads.handle(
        new ConversationKeptEvent(
          UPLOAD_TASK,
          UPLOAD_SESSION,
          conversationId,
          file,
        ),
      ),
    keptOn: ({ taskId, file, conversationId }) =>
      uploads.handle(
        new ConversationKeptEvent(taskId, UPLOAD_SESSION, conversationId, file),
      ),
    settle,
  };
}

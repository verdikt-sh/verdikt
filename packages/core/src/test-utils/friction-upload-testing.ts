import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { SqliteDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";
import { FRICTION_LOG_PORT } from "@repo/core/modules/friction/adapters/friction-log/friction-log.port";
import type { InMemoryFrictionLogAdapter } from "@repo/core/modules/friction/adapters/friction-log/in-memory-friction-log.adapter";
import {
  FRICTION_UPLOAD_REPOSITORY,
  type FrictionUploadRepositoryPort,
} from "@repo/core/modules/friction/database/friction-upload/friction-upload.repository.port";
import type { FrictionUploadAggregate } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.aggregate";
import type { FrictionMember } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.types";
import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";
import { CoreFrictionModule } from "@repo/core/modules/friction/friction.module";
import { FrictionService } from "@repo/core/modules/friction/friction.service";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import { FakeFrictionShelf } from "@repo/core/modules/server/adapters/server-api/fake-friction-shelf.fixture";
import {
  FAKE_ORGANISATION_ID,
  type FakeServerScriptInput,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import {
  type FrictionsStored,
  type FrictionUpload,
  type PutFrictionsRefusal,
  SERVER_API_PORT,
  type ServerAnswer,
  type ServerFrictionsPort,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import type { ServerLink } from "@repo/core/modules/server/domain/server/server.types";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  RecordingServer,
  withoutComputerName,
} from "@repo/core/test-utils/server-testing";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";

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
  features: ["frictions"],
  accounts: [...ACCOUNTS],
};

const REPORTED_AT = new Date("2026-12-05T09:12:03.120Z");

type FrictionsAnswer = ServerAnswer<FrictionsStored, PutFrictionsRefusal>;

export class FrictionServer extends RecordingServer {
  public readonly batches: FrictionUpload[][] = [];
  public readonly answers = new Map<number, FrictionsAnswer>();

  private readonly kept = new FakeFrictionShelf((key) => this.member(key));
  public override readonly frictions: ServerFrictionsPort = {
    report: async (session, frictions) => {
      const index = this.batches.push([...frictions]) - 1;
      return (
        this.answers.get(index) ?? (await this.kept.report(session, frictions))
      );
    },
  };
}

export interface FrictionOwner {
  orgId: string | null;
  owner: string;
}

export function frictionOf(
  index: number,
  { orgId, owner }: FrictionOwner,
): Friction {
  return {
    id: `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`,
    reportedAt: REPORTED_AT,
    sentence: `friction ${index}`,
    taskId: "0190a3c2-7b1e-7c00-8000-0000000000d1",
    sessionId: "0190a3c2-7b1e-7c00-9000-0000000000b1",
    orgId,
    owner,
    repo: { name: "platform", remote: "github.com/northwind/platform" },
    model: "opus",
    agent: "claude",
    agentVersion: "2.4.1",
  };
}

export interface FrictionUploadBed {
  tasks: TaskCreationBed;
  api: FrictionServer;
  log: InMemoryFrictionLogAdapter;
  server: ServerService;
  frictions: FrictionService;
  rows: () => Promise<FrictionUploadAggregate[]>;
  member: () => Promise<FrictionMember>;
  keep: (owner: FrictionOwner, count: number) => Promise<void>;
  script: (changes: Partial<FakeServerScriptInput>) => Promise<void>;
  connect: (email?: string) => Promise<void>;
  settle: () => Promise<void>;
  changed: () => Promise<void>;
  check: () => Promise<void>;
  link: () => Promise<ServerLink | null>;
  sent: () => string[];
}

export async function writeFrictionScript(
  directory: string,
  changes: Partial<FakeServerScriptInput> = {},
): Promise<void> {
  await writeFile(
    join(directory, "test-server.json"),
    JSON.stringify({ ...SCRIPT, ...changes }),
  );
}

export interface FrictionUploadBedOptions {
  directory: string;
  restartOf: FrictionUploadBed | null;
}

export async function bootFrictionUploads({
  directory,
  restartOf,
}: FrictionUploadBedOptions): Promise<FrictionUploadBed> {
  const scriptFile = join(directory, "test-server.json");
  const api = restartOf?.api ?? new FrictionServer(scriptFile);
  const kept = restartOf?.log ?? null;
  const tasks = await bootTaskCreation({
    dialect: new SqliteDatabaseDialectAdapter({
      filename: join(directory, "app.db"),
    }),
    env: { VERDIKT_APP_VERSION: "0.1.0" },
    imports: [
      CoreSecretStoreModule.forRoot({
        cipher: {
          encrypt: (plain: string) => Promise.resolve(plain),
          decrypt: (cipher: string) => Promise.resolve(cipher),
        },
      }),
      CoreServerModule.forRoot({ scriptFile }),
      CoreFrictionModule,
    ],
    overrides: [
      { provide: SERVER_API_PORT, useValue: api },
      ...(kept === null
        ? []
        : [{ provide: FRICTION_LOG_PORT, useValue: kept }]),
      ...withoutComputerName(),
    ],
  });
  const { module } = tasks;
  const server = module.get(ServerService);
  const frictions = module.get(FrictionService);
  const log = module.get<symbol, InMemoryFrictionLogAdapter>(FRICTION_LOG_PORT);
  const repository = module.get<symbol, FrictionUploadRepositoryPort>(
    FRICTION_UPLOAD_REPOSITORY,
  );
  let orgId = FAKE_ORGANISATION_ID;
  const settle = () => frictions.handle(new ServerCheckedEvent(orgId));
  let numbered = restartOf?.log.frictions().length ?? 0;
  return {
    tasks,
    api,
    log,
    server,
    frictions,
    rows: () => repository.findAll(),
    member: async () => {
      const membership = await server.membership(orgId);
      if (membership === null) {
        throw new Error("no member is signed in");
      }
      return { orgId: membership.organisationId, owner: membership.memberId };
    },
    keep: async (owner, count) => {
      for (let index = 0; index < count; index += 1) {
        numbered += 1;
        await log.append(frictionOf(numbered, owner));
      }
    },
    script: (changes) => writeFrictionScript(directory, changes),
    connect: async (email = "alex@northwind.dev") => {
      const account = ACCOUNTS.find((each) => each.email === email);
      ({ orgId } = await server.connect({
        server: "https://verdikt.northwind.dev",
        email,
        password: account?.password ?? "",
      }));
      await server.check(orgId);
      await settle();
    },
    settle,
    changed: () => frictions.handle(new ServerStateChangedEvent(orgId, true)),
    check: () => server.check(orgId),
    link: async () => (await server.connection(orgId))?.link ?? null,
    sent: () => api.batches.flat().map(({ sentence }) => sentence),
  };
}

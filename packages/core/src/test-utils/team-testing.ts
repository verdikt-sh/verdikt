import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { INestApplicationContext } from "@nestjs/common";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import {
  type FakeServerScriptInput,
  memberIdOf,
  FAKE_ORGANISATION_ID,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TurnTaskCommand } from "@repo/core/modules/task/commands/turn-task/turn-task.command";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import type {
  TaskResponseDto,
  TaskState,
} from "@repo/core/modules/task/task.service";
import {
  MEMBER_TASK_REPOSITORY,
  type MemberTaskRepositoryPort,
} from "@repo/core/modules/team/database/member-task/member-task.repository.port";
import type { Card } from "@repo/core/modules/team/domain/board/board.types";
import { GetBoardQuery } from "@repo/core/modules/team/queries/get-board/get-board.query";
import {
  BOARD,
  type BoardPort,
} from "@repo/core/modules/team/services/board/board.port";
import { DueMemberDocumentsService } from "@repo/core/modules/team/services/member-document-copy/due-member-documents.service";
import { CoreTeamModule } from "@repo/core/modules/team/team.module";
import { TeamService } from "@repo/core/modules/team/team.service";
import {
  bootDocuments,
  type DocumentBed,
} from "@repo/core/test-utils/document-testing";
import { withoutComputerName } from "@repo/core/test-utils/server-testing";
import type { TaskCreationBedOptions } from "@repo/core/test-utils/task-creation-testing";
import { documentKindOf } from "@repo/server-contract/document-path";
import { vi } from "vitest";

export const TEAM_ORG = "0193f5a0-7c1e-7a00-8000-000000000001";

const TEAM_EMAIL = "alex@northwind.dev";

const TEAM_PASSWORD = "pw";

export const TEAM_ME = memberIdOf(TEAM_EMAIL);

const OPEN_CIPHER = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};

export type ScriptedMembers = NonNullable<FakeServerScriptInput["members"]>;

export function scriptedMember(id: string, name: string): ScriptedMembers {
  return [
    { id, name, email: `${id}@northwind.dev`, role: "member", deviceCount: 1 },
  ];
}

type ScriptedAnswers = FakeServerScriptInput["answers"];

export interface TeamBed extends DocumentBed {
  team: TeamService;
  server: ServerService;
  connect: () => Promise<void>;
  script: (
    members: ScriptedMembers,
    answers?: ScriptedAnswers,
  ) => Promise<void>;
}

export async function bootTeam({
  directory,
  env = {},
  imports = [],
  overrides = [],
  dialect,
  features = [],
}: {
  directory: string;
  features?: readonly string[];
  env?: Record<string, string>;
  imports?: NonNullable<TaskCreationBedOptions["imports"]>;
  overrides?: NonNullable<TaskCreationBedOptions["overrides"]>;
  dialect?: TaskCreationBedOptions["dialect"];
}): Promise<TeamBed> {
  const scriptFile = join(directory, "test-server.json");
  const script = (
    members: ScriptedMembers,
    answers: ScriptedAnswers = "ok",
  ): Promise<void> =>
    writeFile(
      scriptFile,
      JSON.stringify({
        answers,
        organisation: "Northwind",
        organisationId: TEAM_ORG,
        release: "0.1.0",
        protocol: 1,
        appFloor: { protocol: 1, release: "0.1.0" },
        features,
        accounts: [
          { email: TEAM_EMAIL, password: TEAM_PASSWORD, role: "member" },
        ],
        members,
      }),
    );
  await script([]);
  const bed = await bootDocuments({
    env: { VERDIKT_APP_VERSION: "0.1.0", ...env },
    imports: [
      CoreSecretStoreModule.forRoot({ cipher: OPEN_CIPHER }),
      CoreServerModule.forRoot({ scriptFile }),
      CoreTeamModule,
      ...imports,
    ],
    overrides: [...withoutComputerName(), ...overrides],
    ...(dialect === undefined ? {} : { dialect }),
  });
  const server = bed.module.get(ServerService);
  return {
    ...bed,
    team: bed.module.get(TeamService),
    server,
    script,
    connect: async () => {
      await server.connect({
        server: "https://verdikt.northwind.dev",
        email: TEAM_EMAIL,
        password: TEAM_PASSWORD,
      });
      await bed.module
        .get(PreferenceService)
        .attachOrganisation({ orgId: TEAM_ORG, owner: TEAM_ME });
      for (const outbox of bed.module.get(CommentService).syncOutboxes()) {
        await outbox.open(TEAM_ORG);
      }
    },
  };
}

export async function mirroredTaskIds(
  app: INestApplicationContext,
): Promise<string[]> {
  const tasks = await app
    .get<symbol, MemberTaskRepositoryPort>(MEMBER_TASK_REPOSITORY)
    .findAll();
  return tasks.map(({ id }) => id);
}

export async function mirroredDocumentIds(
  app: INestApplicationContext,
): Promise<string[]> {
  const tasks = await app
    .get<symbol, MemberTaskRepositoryPort>(MEMBER_TASK_REPOSITORY)
    .findAll();
  return tasks.flatMap(({ documents }) => documents.map(({ id }) => id));
}

export interface TheirTaskPulling {
  orgId: string;
  taskId: string;
  archivedAt: Date | null;
}

export async function pullTheirTask(
  app: INestApplicationContext,
  { orgId, taskId, archivedAt }: TheirTaskPulling,
): Promise<void> {
  const at = new Date().toISOString();
  await app.get(TeamService).applyRemote({
    orgId,
    tasks: [
      {
        id: taskId,
        owner: "a-colleague",
        createdAt: at,
        updatedAt: at,
        deletedAt: null,
        title: "Their task",
        repoName: "verdikt",
        branch: null,
        archivedAt: archivedAt?.toISOString() ?? null,
      },
    ],
    documents: [],
  });
}

export const THEIR_OWNER = "0190a3c2-7b1e-7c00-8000-0000000000e2";

const THEIR_CREATED = "2026-11-01T09:00:00.000Z";

const THEIR_EDITED = "2026-11-03T09:00:00.000Z";

const DIRECTORY_WAIT_MS = 5_000;

export function theirTaskId(index: number): string {
  return `0193f5a0-7c1e-7a00-8000-${String(index).padStart(12, "0")}`;
}

export function theirTask(
  index: number,
  change: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    id: theirTaskId(index),
    owner: THEIR_OWNER,
    createdAt: THEIR_CREATED,
    updatedAt: THEIR_CREATED,
    deletedAt: null,
    title: `Their task ${index}`,
    repoName: "verdikt",
    branch: null,
    archivedAt: null,
    ...change,
  };
}

export function theirDocument(
  index: number,
  change: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    id: `0193f5a0-7c1e-7d00-8000-${String(index).padStart(12, "0")}`,
    owner: THEIR_OWNER,
    createdAt: THEIR_CREATED,
    updatedAt: THEIR_EDITED,
    deletedAt: null,
    taskId: theirTaskId(1),
    path: "plan.md",
    contentHash: "hash-plan",
    size: 12,
    ...change,
  };
}

export async function connectTeam(bed: TeamBed): Promise<void> {
  await bed.script([
    ...scriptedMember(TEAM_ME, "Alex"),
    ...scriptedMember(THEIR_OWNER, "Grace"),
  ]);
  await bed.connect();
  const deadline = Date.now() + DIRECTORY_WAIT_MS;
  while ((await bed.server.members(FAKE_ORGANISATION_ID)).length < 2) {
    if (Date.now() > deadline) {
      throw new Error("the member directory never arrived");
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

export async function pullTheirs(
  bed: TeamBed,
  {
    tasks,
    documents = [],
  }: {
    tasks: Record<string, unknown>[];
    documents?: Record<string, unknown>[];
  },
): Promise<void> {
  const applied = await bed.team.applyRemote({
    orgId: TEAM_ORG,
    tasks,
    documents,
  });
  bed.team.touched([...applied.touched, ...applied.dropped]);
}

interface ShelvedDocumentInput {
  index: number;
  text: string | Uint8Array;
  path?: string;
}

export async function shelveTheirDocument(
  bed: TeamBed,
  { index, text, path = "plan.md" }: ShelvedDocumentInput,
): Promise<Record<string, unknown>> {
  const bytes =
    typeof text === "string" ? new TextEncoder().encode(text) : text;
  const contentHash = createHash("sha256").update(bytes).digest("hex");
  const document = theirDocument(index, {
    path,
    contentHash,
    size: bytes.length,
  });
  const row = {
    visibility: "organization",
    createdAt: THEIR_CREATED,
    updatedAt: THEIR_EDITED,
    deletedAt: null,
  };
  await bed.server.putDocument({
    orgId: FAKE_ORGANISATION_ID,
    upload: {
      hash: contentHash,
      kind: documentKindOf(path) ?? "other-file",
      bytes,
    },
  });
  await bed.server.pushMutations({
    orgId: FAKE_ORGANISATION_ID,
    batch: {
      clientId: randomUUID(),
      mutations: [
        {
          id: 1,
          name: "task.save",
          args: { ...row, id: theirTaskId(1), title: "Their task 1" },
        },
        {
          id: 2,
          name: "document.save",
          args: {
            ...row,
            id: document.id,
            taskId: theirTaskId(1),
            path,
            contentHash,
            size: bytes.length,
          },
        },
      ],
    },
  });
  return document;
}

export const THEIR_SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";

export async function startTheirSession(
  bed: TeamBed,
  taskId = theirTaskId(1),
): Promise<void> {
  await bed.module.get(SessionService).create({
    id: THEIR_SESSION,
    taskId,
    prompt: "Read their plan",
    model: "opus",
    effort: "high",
    permissionMode: "own",
    fastMode: false,
  });
}

export async function listedTasks(bed: TeamBed): Promise<TaskResponseDto[]> {
  const { tasks } = await bed.queries.execute(new ListTasksQuery());
  return tasks;
}

export async function boardCards(bed: TeamBed): Promise<Card[]> {
  const { cards } = await bed.queries.execute(new GetBoardQuery());
  return cards;
}

export async function listedTaskIds(bed: TeamBed): Promise<string[]> {
  return (await listedTasks(bed)).map(({ id }) => id);
}

export function turnTheirTask(
  bed: TeamBed,
  { state, taskId = theirTaskId(1) }: { state: TaskState; taskId?: string },
): Promise<void> {
  return bed.commands.execute(new TurnTaskCommand({ taskId, state }));
}

export function holdBackgroundCopies(app: INestApplicationContext): void {
  vi.spyOn(app.get(DueMemberDocumentsService), "findDue").mockResolvedValue([]);
}

export function breakMemberTaskReads(app: INestApplicationContext): void {
  vi.spyOn(app.get<symbol, BoardPort>(BOARD), "task").mockRejectedValue(
    new Error("the mirror cannot be read"),
  );
}

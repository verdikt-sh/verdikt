import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import {
  PreferenceService,
  type WriteIdentity,
} from "@repo/core/modules/preference/preference.service";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import type {
  PushBatch,
  SyncChange,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  SHAREABLE_DOCUMENT_DB,
  type ShareableDocumentDb,
} from "@repo/core/modules/shareable-document/database/shareable-document.tables";
import { DocumentSettingsService } from "@repo/core/modules/shareable-document/services/document-settings/document-settings.service";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import {
  SYNC_DB,
  type SyncDb,
} from "@repo/core/modules/sync/database/sync.tables";
import { SyncEngineService } from "@repo/core/modules/sync/services/sync-engine/sync-engine.service";
import { SyncPullService } from "@repo/core/modules/sync/services/sync-pull/sync-pull.service";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import {
  TASK_ACTIVITY_DB,
  type TaskActivityDb,
} from "@repo/core/modules/task-activity/database/task-activity.tables";
import {
  TASK_DB,
  type TaskDb,
} from "@repo/core/modules/task/database/task.tables";
import {
  TEAM_DB,
  type TeamDb,
} from "@repo/core/modules/team/database/team.tables";
import {
  bootDocuments,
  type DocumentBed,
} from "@repo/core/test-utils/document-testing";
import { withoutComputerName } from "@repo/core/test-utils/server-testing";
import { LEGACY_DOCUMENT_SETTINGS } from "@repo/server-contract/document-path";
import { vi } from "vitest";

const OPEN = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};

const EMAIL = "alex@northwind.dev";

export const NORTHWIND_ID = "0193f5a0-7c1e-7a00-8000-000000000001";

export interface PushedBatch {
  orgId: string;
  batch: PushBatch;
}

export interface OrganisationBed extends DocumentBed {
  server: ServerService;
  engine: SyncEngineService;
  preferences: PreferenceService;
  pushed: PushedBatch[];
  connect: () => Promise<WriteIdentity>;
  personal: () => Promise<WriteIdentity>;
  goOffline: () => Promise<void>;
  close: () => Promise<void>;
}

export function forgetDocumentSettings(
  { module }: Pick<OrganisationBed, "module">,
  orgId: string,
): void {
  module.get(DocumentSettingsService).follow(orgId, LEGACY_DOCUMENT_SETTINGS);
}

export async function bootOrganisations({
  features = [],
}: { features?: readonly string[] } = {}): Promise<OrganisationBed> {
  const directory = await mkdtemp(join(tmpdir(), "verdikt-organisations-"));
  const scriptFile = join(directory, "test-server.json");
  const script = {
    answers: "ok",
    organisation: "Northwind",
    organisationId: NORTHWIND_ID,
    release: "0.1.0",
    protocol: 1,
    appFloor: { protocol: 1, release: "0.1.0" },
    features,
    accounts: [{ email: EMAIL, password: "pw", role: "member" }],
  };
  await writeFile(scriptFile, JSON.stringify(script));
  const bed = await bootDocuments({
    env: { VERDIKT_APP_VERSION: "0.1.0" },
    imports: [
      CoreSecretStoreModule.forRoot({ cipher: OPEN }),
      CoreServerModule.forRoot({ scriptFile }),
      CoreSyncModule.forRoot({ scriptFile: null }),
    ],
    overrides: withoutComputerName(),
  });
  const server = bed.module.get(ServerService);
  const engine = bed.module.get(SyncEngineService);
  const preferences = bed.module.get(PreferenceService);
  const pushed: PushedBatch[] = [];
  const toServer = server.pushMutations.bind(server);
  vi.spyOn(server, "pushMutations").mockImplementation(async (input) => {
    const answer = await toServer(input);
    pushed.push({ orgId: input.orgId, batch: input.batch });
    return answer;
  });
  return {
    ...bed,
    server,
    engine,
    preferences,
    pushed,
    connect: async () => {
      await server.connect({
        server: "https://verdikt.northwind.dev",
        email: EMAIL,
        password: "pw",
      });
      await preferences.set("currentOrganisation", NORTHWIND_ID);
      await engine.wake(null);
      return preferences.writeIdentity(bed.clock.now(), NORTHWIND_ID);
    },
    personal: () => preferences.localIdentity(bed.clock.now()),
    goOffline: () =>
      writeFile(
        scriptFile,
        JSON.stringify({ ...script, answers: "unreachable" }),
      ),
    close: async () => {
      await bed.module.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}

export function pushedRows(
  pushed: readonly PushedBatch[],
  { orgId, name }: { orgId: string; name: string },
): string[] {
  return pushed
    .filter((sent) => sent.orgId === orgId)
    .flatMap(({ batch }) =>
      batch.mutations
        .filter((mutation) => mutation.name === name)
        .map(({ args }) => String(args.id)),
    );
}

export async function pullPage(
  bed: Pick<OrganisationBed, "module" | "server">,
  rows: readonly Omit<SyncChange, "seq">[],
): Promise<void> {
  const organisation = await bed.module
    .get<symbol, SyncOrganisationRepositoryPort>(SYNC_ORGANISATION_REPOSITORY)
    .findAttachedTo(NORTHWIND_ID);
  if (organisation === null) {
    throw new Error("the bed is attached to no organisation");
  }
  const from = organisation.cursor;
  const reached = from + rows.length;
  vi.spyOn(bed.server, "pullChanges").mockResolvedValueOnce({
    changes: rows.map((change, index) => ({
      ...change,
      seq: from + index + 1,
    })),
    cursor: reached,
    reached,
    more: false,
    directory: null,
    storage: null,
    history: null,
  });
  await bed.module.get(SyncPullService).pull({
    organisation,
    signal: new AbortController().signal,
    announced: () => undefined,
    failed: () => undefined,
    brought: () => Promise.resolve(),
  });
}

export interface OrganisationTables {
  tasks: TaskDb;
  comments: CommentDb;
  documents: ShareableDocumentDb;
  team: TeamDb;
  sync: SyncDb;
  activities: TaskActivityDb;
}

export function organisationTables(bed: OrganisationBed): OrganisationTables {
  return {
    tasks: bed.module.get<symbol, TaskDb>(TASK_DB),
    comments: bed.module.get<symbol, CommentDb>(COMMENT_DB),
    documents: bed.module.get<symbol, ShareableDocumentDb>(
      SHAREABLE_DOCUMENT_DB,
    ),
    team: bed.module.get<symbol, TeamDb>(TEAM_DB),
    sync: bed.module.get<symbol, SyncDb>(SYNC_DB),
    activities: bed.module.get<symbol, TaskActivityDb>(TASK_ACTIVITY_DB),
  };
}

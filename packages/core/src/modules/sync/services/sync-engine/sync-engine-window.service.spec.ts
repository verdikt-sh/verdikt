import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CommentService } from "@repo/core/modules/comment/comment.service";
import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import type { PushBatch } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SyncEngineService } from "@repo/core/modules/sync/services/sync-engine/sync-engine.service";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import { TeamService } from "@repo/core/modules/team/team.service";
import { pullTheirThread } from "@repo/core/test-utils/comment-testing";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import {
  CONNECTED_ORGANISATION_ID,
  withoutComputerName,
} from "@repo/core/test-utils/server-testing";
import { writtenIn } from "@repo/core/test-utils/sync-testing";
import {
  mirroredTaskIds,
  pullTheirTask,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const OPEN = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};

const EMAIL = "alex@northwind.dev";
const NORTHWIND_ID = "0193f5a0-7c1e-7a00-8000-000000000001";
const THEIR_TASK = "0193f5a0-7c1e-7a00-8000-0000000000a1";
const THEIR_THREAD = "0190a3c2-7b1e-7c00-8000-0000000c0090";
const DAY_MS = 24 * 60 * 60 * 1000;

const SCRIPT = JSON.stringify({
  answers: "ok",
  organisation: "Northwind",
  organisationId: NORTHWIND_ID,
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [{ email: EMAIL, password: "pw", role: "member" }],
});

describe("SyncEngineService and the sync window", () => {
  let directory: string;
  let bed: DocumentBed;
  let engine: SyncEngineService;
  let server: ServerService;
  let comments: CommentService;
  let member: WriteIdentity = { orgId: "", owner: "" };
  let applied: PushBatch[];

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-sync-window-"));
    const scriptFile = join(directory, "test-server.json");
    await writeFile(scriptFile, SCRIPT);
    bed = await bootDocuments({
      env: { VERDIKT_APP_VERSION: "0.1.0" },
      imports: [
        CoreSecretStoreModule.forRoot({ cipher: OPEN }),
        CoreServerModule.forRoot({ scriptFile }),
        CoreSyncModule.forRoot({ scriptFile: null }),
      ],
      overrides: withoutComputerName(),
    });
    engine = bed.module.get(SyncEngineService);
    server = bed.module.get(ServerService);
    comments = bed.module.get(CommentService);
    applied = [];
    const toServer = server.pushMutations.bind(server);
    vi.spyOn(server, "pushMutations").mockImplementation(async (batch) => {
      const answer = await toServer(batch);
      if (answer.kind === "pushed") {
        applied.push(batch.batch);
      }
      return answer;
    });
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function connect(): Promise<void> {
    await server.connect({
      server: "https://verdikt.northwind.dev",
      email: EMAIL,
      password: "pw",
    });
    const membership = await server.membership(CONNECTED_ORGANISATION_ID);
    member = {
      orgId: membership?.organisationId ?? "",
      owner: membership?.memberId ?? "",
    };
    await writtenIn(bed.module, member);
    await engine.wake(null);
  }

  it("prunes the tasks of other members at each pass of an attached organisation, and forgets the threads of the tasks it pruned", async () => {
    await connect();
    await pullTheirTask(bed.module, {
      orgId: member.orgId,
      taskId: THEIR_TASK,
      archivedAt: new Date(bed.clock.now().getTime() - 29 * DAY_MS),
    });
    await pullTheirThread(bed.module, {
      ...member,
      threadId: THEIR_THREAD,
      taskId: THEIR_TASK,
    });
    const kept = await comments.threadsOf(THEIR_TASK);

    await engine.wake(null);
    const sameDay = await mirroredTaskIds(bed.module);
    bed.clock.advance(2 * DAY_MS);
    await engine.wake(null);

    expect(kept.map(({ id }) => id)).toEqual([THEIR_THREAD]);
    expect(sameDay).toEqual([THEIR_TASK]);
    await expect(mirroredTaskIds(bed.module)).resolves.toEqual([]);
    await expect(comments.threadsOf(THEIR_TASK)).resolves.toEqual([]);
  });

  it("still uploads when the prune fails, and says so in the log", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    vi.spyOn(bed.module.get(TeamService), "passed").mockRejectedValue(
      new Error("the database is busy"),
    );

    await connect();

    expect(
      applied.flatMap(({ mutations }) =>
        mutations
          .filter(({ name }) => name === "task.save")
          .map(({ args }) => String(args.id)),
      ),
    ).toEqual([documentTaskId(1)]);
    expect(bed.logger.messages("warn")).toContain(
      "the tasks of other members that left the sync window could not be pruned",
    );
  });
});

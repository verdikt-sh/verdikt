import { FRICTION_LOG_PORT } from "@repo/core/modules/friction/adapters/friction-log/friction-log.port";
import type { InMemoryFrictionLogAdapter } from "@repo/core/modules/friction/adapters/friction-log/in-memory-friction-log.adapter";
import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";
import { CoreFrictionModule } from "@repo/core/modules/friction/friction.module";
import { FrictionToolService } from "@repo/core/modules/friction/services/friction-tool/friction-tool.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { frictionOf } from "@repo/core/test-utils/friction-upload-testing";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SINCE = new Date("2026-12-20T00:00:00.000Z");
const INSIDE = new Date("2026-12-24T09:00:00.000Z");
const BEFORE = new Date("2026-12-19T23:59:59.000Z");
const SOLO = frictionOf(1, { orgId: null, owner: "me" });
const MORE_THAN_A_PAGE = 1005;

describe("FrictionToolService", () => {
  let bed: TaskCreationBed;
  let log: InMemoryFrictionLogAdapter;

  beforeEach(async () => {
    bed = await bootTaskCreation({ imports: [CoreFrictionModule] });
    log = bed.module.get<symbol, InMemoryFrictionLogAdapter>(FRICTION_LOG_PORT);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function told(originUrl: string | null, limit = 10) {
    const { id: repoId } = await bed.addRepo({
      root: "/code/platform",
      originUrl,
    });
    const telling = vi.spyOn(
      bed.module.get(ToolService, { strict: false }),
      "tellFrictionsWith",
    );
    bed.module.get(FrictionToolService).onModuleInit();
    const frictions = await telling.mock.calls[0]?.[0]({
      repoId,
      since: SINCE,
      limit,
    });
    return frictions?.map(({ sentence }) => sentence);
  }

  async function keep(...frictions: Partial<Friction>[]): Promise<void> {
    for (const friction of frictions) {
      await log.append({ ...SOLO, reportedAt: INSIDE, ...friction });
    }
  }

  it("tells the tools the frictions of a repository since a date, the latest first", async () => {
    await keep(
      { reportedAt: BEFORE, sentence: "too old" },
      { reportedAt: SINCE, sentence: "first" },
      {
        repo: { name: "platform", remote: "github.com/other/platform" },
        sentence: "of another repository",
      },
    );
    log.appendRaw("not a line\n");
    await keep({ sentence: "second" });

    await expect(
      told("git@github.com:northwind/platform.git"),
    ).resolves.toEqual(["second", "first"]);
  });

  it("knows a repository with no remote by its name", async () => {
    await keep(
      { sentence: "with a remote" },
      { repo: { name: "platform", remote: null }, sentence: "mine" },
      { repo: { name: "widget", remote: null }, sentence: "not mine" },
    );

    await expect(told(null)).resolves.toEqual(["mine"]);
  });

  it("reads the whole log, and gives the latest up to the limit", async () => {
    await keep(
      ...Array.from({ length: MORE_THAN_A_PAGE }, (_each, index) => ({
        sentence: String(index),
      })),
    );

    await expect(
      told("git@github.com:northwind/platform.git", 2),
    ).resolves.toEqual(["1004", "1003"]);
  });
});

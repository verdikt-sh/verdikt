import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  TOOL_CALL_REPOSITORY,
  type ToolCallRepositoryPort,
} from "@repo/core/modules/tool/database/tool-call/tool-call.repository.port";
import {
  TOOL_DB,
  type ToolDb,
} from "@repo/core/modules/tool/database/tool.tables";
import { ToolCallAggregate } from "@repo/core/modules/tool/domain/tool-call/tool-call.aggregate";
import type { ToolCallEnd } from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import {
  type FrictionTeller,
  MOST_TROUBLES,
  ToolTroubleService,
} from "@repo/core/modules/tool/services/tool-trouble/tool-trouble.service";
import {
  bootTools,
  IN_MEMORY_TOOLS_HOME,
  TOOL_BED_ROOT,
  type ToolBed,
} from "@repo/core/test-utils/tool-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SINCE = new Date("2026-12-20T00:00:00.000Z");
const INSIDE = new Date("2026-12-24T09:00:00.000Z");
const BEFORE = new Date("2026-12-19T23:59:59.000Z");
const FAILED: ToolCallEnd = {
  ending: "code",
  exitCode: 1,
  failure: "No client is called Nova.",
  outputs: null,
};
const PASSED: ToolCallEnd = { ...FAILED, exitCode: 0, failure: null };
const LOG_LINES = 3;

interface Kept {
  root: string;
  tool: string;
  at: Date;
  end: ToolCallEnd;
}

function callOf(index: number, kept: Partial<Kept>): ToolCallAggregate {
  const { root, tool, at, end } = {
    root: TOOL_BED_ROOT,
    tool: "clients/find",
    at: INSIDE,
    end: FAILED,
    ...kept,
  };
  const call = ToolCallAggregate.open({
    id: `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`,
    root,
    tool,
    fingerprint: "f",
    caller: { kind: "person" },
    runsIn: null,
    given: {
      values: { name: ["Nova"] },
      arguments: [],
      masked: { values: [], arguments: false },
    },
    at,
  });
  call.start({ fingerprint: "f", at });
  call.end({
    ...end,
    log: {
      lines: Array.from({ length: LOG_LINES }, (_line, n) => ({
        n,
        stream: "err",
        text: "a line of the log",
      })),
      dropped: 0,
    },
    at,
  });
  return call;
}

describe("ToolTroubleService", () => {
  let bed: ToolBed;
  let troubles: ToolTroubleService;
  let count: number;

  beforeEach(async () => {
    count = 0;
    bed = await bootTools();
    troubles = bed.module.get(ToolTroubleService, { strict: false });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function keep(...kept: Partial<Kept>[]): Promise<void> {
    const calls = bed.module.get<symbol, ToolCallRepositoryPort>(
      TOOL_CALL_REPOSITORY,
      { strict: false },
    );
    for (const each of kept) {
      count += 1;
      await calls.save(callOf(count, each));
    }
  }

  const read = () => troubles.troubles({ repoId: bed.repoId, since: SINCE });

  it("gives the failed calls of the project tools since the date, the latest first", async () => {
    await keep(
      { tool: "stats/median", at: SINCE },
      { at: INSIDE },
      { tool: "stats/share", at: BEFORE },
      { tool: "videos/list", end: PASSED },
      { root: "/code/other" },
      { root: IN_MEMORY_TOOLS_HOME },
    );

    const { calls, hasMoreCalls } = await read();

    expect(calls.map(({ tool }) => tool)).toEqual([
      "clients/find",
      "stats/median",
    ]);
    expect(calls[0]).toEqual({
      tool: "clients/find",
      at: INSIDE,
      caller: "person",
      given: {
        values: { name: ["Nova"] },
        arguments: [],
        masked: { values: [], arguments: false },
      },
      ending: "code",
      exitCode: 1,
      failure: "No client is called Nova.",
    });
    expect(hasMoreCalls).toBe(false);
  });

  it("reads every tool in one query, and stops at the most it gives", async () => {
    await keep(
      ...Array.from({ length: MOST_TROUBLES + 2 }, (_each, index) => ({
        tool: `folder/tool-${String(index % 7)}`,
        at: new Date(INSIDE.getTime() + index),
      })),
    );
    const selected = vi.spyOn(
      bed.module.get<symbol, ToolDb>(TOOL_DB, { strict: false }),
      "selectFrom",
    );

    const { calls, hasMoreCalls } = await read();

    expect(calls).toHaveLength(MOST_TROUBLES);
    expect(hasMoreCalls).toBe(true);
    expect(
      selected.mock.calls.filter(
        ([table]) => JSON.stringify(table) === '"tool_call"',
      ),
    ).toHaveLength(1);
  });

  it("gives the frictions it is told, their secrets masked, up to the most it gives", async () => {
    vi.spyOn(
      bed.module.get(FlowSecretService, { strict: false }),
      "maskText",
    ).mockImplementation((text) => text.replace("sk-9876", "••••"));
    const told = vi.fn<FrictionTeller>(({ limit }) =>
      Promise.resolve(
        Array.from({ length: limit }, (_each, index) => ({
          at: INSIDE,
          sentence: `sk-9876 is refused ${String(index)}`,
        })),
      ),
    );
    troubles.tellFrictionsWith(told);

    const { frictions, hasMoreFrictions } = await read();

    expect(told).toHaveBeenCalledExactlyOnceWith({
      repoId: bed.repoId,
      since: SINCE,
      limit: MOST_TROUBLES + 1,
    });
    expect(frictions).toHaveLength(MOST_TROUBLES);
    expect(frictions[0]).toEqual({ at: INSIDE, sentence: "•••• is refused 0" });
    expect(hasMoreFrictions).toBe(true);
  });
});

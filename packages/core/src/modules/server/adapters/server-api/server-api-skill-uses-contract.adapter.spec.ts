import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type {
  ServerApiPort,
  SessionKey,
  SharedSkillUse,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  closeReachedServers,
  SERVER_API_IMPLEMENTATIONS,
} from "@repo/core/test-utils/server-api-implementations";
import type { SharedFlowStepStart } from "@repo/server-contract/shared-flow-step-start";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT: FakeServerScriptInput = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [
    { email: "alex@northwind.dev", password: "correct-horse", role: "member" },
  ],
};

const SIGN_IN = {
  email: "alex@northwind.dev",
  password: "correct-horse",
  deviceName: "MacBook Pro",
  appVersion: "0.1.0",
};

function use(id: string): SharedSkillUse {
  return {
    id,
    at: "2026-12-06T09:30:00.000Z",
    skill: "review-pr",
    level: "project",
    caller: "flow",
    flow: "ship",
    flowLevel: "organisation",
    flowRun: "run-1",
    flowStep: 2,
    flowSteps: 4,
    repo: "verdikt",
    task: "task-1",
    session: "session-1",
    conversation: "conversation-1",
    model: "opus",
    effort: "high",
  };
}

function stepStart(id: string): SharedFlowStepStart {
  return {
    id,
    at: "2026-12-06T09:40:00.000Z",
    flow: "ship",
    flowLevel: "organisation",
    run: "0193a0c2-7b1e-7c3a-9f00-0000000000f1",
    task: "task-1",
    step: 3,
    steps: 4,
    repo: null,
  };
}

const FIRST_START = stepStart("0193a0c2-7b1e-7c3a-9f00-000000000011");
const SECOND_START = stepStart("0193a0c2-7b1e-7c3a-9f00-000000000012");

const FIRST = use("0193a0c2-7b1e-7c3a-9f00-000000000001");
const SECOND = use("0193a0c2-7b1e-7c3a-9f00-000000000002");

describe.each(SERVER_API_IMPLEMENTATIONS)(
  "$name keeps the skill uses half of the server API port's contract",
  ({ reach }) => {
    let directory: string;
    let file: string;
    let api: ServerApiPort;
    let origin: string;
    let session: SessionKey;

    async function script(changes: Partial<FakeServerScriptInput>) {
      await writeFile(file, JSON.stringify({ ...SCRIPT, ...changes }));
    }

    beforeEach(async () => {
      directory = await mkdtemp(join(tmpdir(), "verdikt-fake-server-"));
      file = join(directory, "test-server.json");
      await script({});
      const reached = await reach(file);
      api = reached.api();
      origin = reached.origin;
      const signedIn = await api.signIn(origin, SIGN_IN);
      if (!signedIn.ok) throw new Error("the sign-in was refused");
      session = { origin, token: signedIn.value.token };
    });

    afterEach(async () => {
      await closeReachedServers();
      await rm(directory, { recursive: true, force: true });
    });

    it("says how many uses it kept, and keeps a replayed one once", async () => {
      expect(await api.skillUses.append(session, [FIRST, SECOND])).toEqual({
        ok: true,
        value: { stored: 2, unfit: [] },
      });
      expect(await api.skillUses.append(session, [SECOND])).toEqual({
        ok: true,
        value: { stored: 0, unfit: [] },
      });
    });

    it("keeps nothing from an empty batch", async () => {
      expect(await api.skillUses.append(session, [])).toEqual({
        ok: true,
        value: { stored: 0, unfit: [] },
      });
    });

    it("sends only the uses the contract takes, and names the others", async () => {
      const tooLong = { ...SECOND, effort: "x".repeat(33) };

      expect(await api.skillUses.append(session, [FIRST, tooLong])).toEqual({
        ok: true,
        value: { stored: 1, unfit: [SECOND.id] },
      });
      expect(await api.skillUses.append(session, [SECOND])).toEqual({
        ok: true,
        value: { stored: 1, unfit: [] },
      });
    });

    it("sends a level and a caller the server has never heard of, as they are", async () => {
      expect(
        await api.skillUses.append(session, [
          { ...FIRST, level: "team", caller: "scheduler", flowLevel: "team" },
        ]),
      ).toEqual({ ok: true, value: { stored: 1, unfit: [] } });
    });

    it("never sends a personal use, and names it", async () => {
      expect(
        await api.skillUses.append(session, [
          FIRST,
          { ...SECOND, level: "personal" },
        ]),
      ).toEqual({ ok: true, value: { stored: 1, unfit: [SECOND.id] } });
    });

    it("says how many flow step starts it kept, and keeps a replayed one once", async () => {
      expect(
        await api.skillUses.appendFlowStepStarts(session, [
          FIRST_START,
          SECOND_START,
        ]),
      ).toEqual({ ok: true, value: { stored: 2, unfit: [] } });
      expect(
        await api.skillUses.appendFlowStepStarts(session, [SECOND_START]),
      ).toEqual({
        ok: true,
        value: { stored: 0, unfit: [] },
      });
    });

    it("never sends the flow step start of a personal flow, nor one past its flow's last step, and names them", async () => {
      expect(
        await api.skillUses.appendFlowStepStarts(session, [
          FIRST_START,
          { ...SECOND_START, flowLevel: "personal" },
          { ...stepStart("0193a0c2-7b1e-7c3a-9f00-000000000013"), step: 4 },
        ]),
      ).toEqual({
        ok: true,
        value: {
          stored: 1,
          unfit: [SECOND_START.id, "0193a0c2-7b1e-7c3a-9f00-000000000013"],
        },
      });
    });

    it("answers nothing for flow step starts while the server is out of reach", async () => {
      await script({ answers: "unreachable" });

      expect(
        await api.skillUses.appendFlowStepStarts(session, [FIRST_START]),
      ).toEqual({
        ok: false,
        failure: "unreachable",
      });
    });

    it("refuses a session it does not know", async () => {
      expect(
        await api.skillUses.append({ origin, token: "unknown" }, [FIRST]),
      ).toEqual({ ok: false, failure: "unauthorized" });
    });

    it("answers nothing while the server is out of reach", async () => {
      await script({ answers: "unreachable" });

      expect(await api.skillUses.append(session, [FIRST])).toEqual({
        ok: false,
        failure: "unreachable",
      });
    });

    it("refuses the batch as busy while it limits its rate", async () => {
      await script({ answers: "busy" });

      expect(await api.skillUses.append(session, [FIRST])).toEqual({
        ok: false,
        failure: "refused",
        reason: "busy",
        retryAfterMs: 2_000,
      });
    });
  },
);

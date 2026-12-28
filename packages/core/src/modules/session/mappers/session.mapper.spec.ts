import { SessionMapper } from "@repo/core/modules/session/mappers/session.mapper";
import type { SessionTable } from "@repo/db/sqlite/tables/session.table";
import type { Selectable } from "kysely";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-11-16T10:00:00.000Z");

const ROW: Selectable<SessionTable> = {
  id: "0190a3c2-7b1e-7c00-9000-000000000001",
  task_id: "0190a3c2-7b1e-7c00-8000-000000000001",
  lane_id: "0193f5a0-7c1e-7a00-8000-0000000001a1",
  conversation_id: "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b",
  resumed_conversation_id: "9c2e4d1a-5b6f-4a7c-8d9e-0f1a2b3c4d5e",
  title: "Fix the login",
  prompt: "Fix the login",
  state: "off",
  status: "unread",
  marked_unread: true,
  started: true,
  model: "sonnet",
  effort: "max",
  permission_mode: "accept-edits",
  fast_mode: true,
  conversation_file: "/home/.claude/projects/-work/4b1f6c1e.jsonl",
  pending_prompt: "/implement add a button",
  step_instruction: null,
  step_index: null,
  step_env_json: null,
  agent: "codex",
  last_active_at: AT,
  archived_at: AT,
  first_started_at: new Date("2026-01-01T00:00:00Z"),
  created_at: AT,
  updated_at: AT,
};

describe("SessionMapper", () => {
  const mapper = new SessionMapper();

  it("reads a row back into the same row", () => {
    expect(mapper.toPersistence(mapper.toDomain(ROW))).toEqual(ROW);
  });

  it("reads an effort it does not know as high, and a permission mode it does not know as ask", () => {
    const session = mapper.toDomain({
      ...ROW,
      effort: "boundless",
      permission_mode: "yolo",
    });

    expect(session.effort).toBe("high");
    expect(session.permissionMode).toBe("ask");
  });

  it("takes the creation of a session for its first start when it started before that was kept", () => {
    const session = mapper.toDomain({ ...ROW, first_started_at: null });

    session.start(new Date("2026-11-17T10:00:00.000Z"));

    expect(session.firstStartedAt).toEqual(AT);
  });

  it("reads a session kept before agents were recorded as a Claude session, and keeps the name of an agent it does not know", () => {
    expect(mapper.toDomain({ ...ROW, agent: null }).agent).toBe("claude");
    expect(mapper.toDomain({ ...ROW, agent: "gemini" }).agent).toBe("gemini");
  });
});

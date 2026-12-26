import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";

import { exceptionDataOf } from "./exception-codes.js";

const HOLDER = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  organisation: "Northwind",
  name: "Alex",
  email: null,
};

function heldBy(data: unknown): ORPCError<string, unknown> {
  return new ORPCError("SERVER.OTHER_MEMBER", { data });
}

describe("exceptionDataOf", () => {
  it("reads who holds the connection, and only the fields it knows", () => {
    const error = heldBy({ ...HOLDER, role: "admin" });

    expect(exceptionDataOf(error, "SERVER.OTHER_MEMBER")).toEqual(HOLDER);
  });

  it("reads the scripts a flow could not start with", () => {
    const error = new ORPCError("FLOW_START.SCRIPT_GONE", {
      data: { scripts: ["lint.sh"] },
    });

    expect(exceptionDataOf(error, "FLOW_START.SCRIPT_GONE")).toEqual({
      scripts: ["lint.sh"],
    });
  });

  it("reads why the files of a task cannot change", () => {
    const reason = "A merge is under way in this worktree.";
    const error = new ORPCError("CHECKPOINT.CODE_STAYS", { data: { reason } });

    expect(exceptionDataOf(error, "CHECKPOINT.CODE_STAYS")).toEqual({ reason });
  });

  it("reads nothing from an error of another code", () => {
    expect(
      exceptionDataOf(heldBy(HOLDER), "FLOW_START.SCRIPT_GONE"),
    ).toBeNull();
  });

  it.each([
    ["no data", undefined],
    ["null", null],
    ["a text", "Northwind"],
    ["a missing field", { orgId: HOLDER.orgId }],
    ["a name that is no text", { ...HOLDER, name: 4 }],
    ["an organisation that is null", { ...HOLDER, organisation: null }],
  ])("reads nothing from %s", (_, data) => {
    expect(exceptionDataOf(heldBy(data), "SERVER.OTHER_MEMBER")).toBeNull();
  });

  it.each([
    ["no list", { scripts: "lint.sh" }],
    ["a script that is no text", { scripts: ["lint.sh", 3] }],
  ])("reads nothing from %s of scripts", (_, data) => {
    const error = new ORPCError("FLOW_START.SCRIPT_UNREADABLE", { data });

    expect(exceptionDataOf(error, "FLOW_START.SCRIPT_UNREADABLE")).toBeNull();
  });
});

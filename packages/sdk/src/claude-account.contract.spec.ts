import { describe, expect, it } from "vitest";

import {
  addClaudeAccountInputSchema,
  claudeAccountSchema,
  enterSignInCodeInputSchema,
  renameClaudeAccountInputSchema,
  signInChangeSchema,
} from "./claude-account.contract.js";

describe("claudeAccountContract", () => {
  it("takes an account name trimmed, and refuses one that is blank or longer than 100 characters", () => {
    expect(addClaudeAccountInputSchema.parse({ name: "  Work " })).toEqual({
      name: "Work",
    });
    for (const name of ["", "   ", "x".repeat(101)]) {
      expect(addClaudeAccountInputSchema.safeParse({ name }).success).toBe(
        false,
      );
    }
    expect(
      addClaudeAccountInputSchema.safeParse({ name: "x".repeat(100) }).success,
    ).toBe(true);
  });

  it("renames the account its id names, the default one included, and needs an id", () => {
    expect(
      renameClaudeAccountInputSchema.parse({
        accountId: "default",
        name: " Client ",
      }),
    ).toEqual({ accountId: "default", name: "Client" });
    expect(
      renameClaudeAccountInputSchema.safeParse({
        accountId: "",
        name: "Client",
      }).success,
    ).toBe(false);
  });

  it("answers the default row with no name and a state never read", () => {
    const row = {
      id: "default",
      kind: "default",
      name: null,
      state: "not-read",
      email: null,
      plan: null,
    };
    expect(claudeAccountSchema.parse(row)).toEqual(row);
    expect(
      claudeAccountSchema.safeParse({ ...row, state: "logged-in" }).success,
    ).toBe(false);
    expect(claudeAccountSchema.safeParse({ ...row, extra: 1 }).success).toBe(
      false,
    );
  });

  it("takes a pasted sign-in code trimmed, and refuses a blank one", () => {
    expect(
      enterSignInCodeInputSchema.parse({ accountId: "a", code: " 12ab#x \n" }),
    ).toEqual({ accountId: "a", code: "12ab#x" });
    expect(
      enterSignInCodeInputSchema.safeParse({ accountId: "a", code: "  " })
        .success,
    ).toBe(false);
  });

  it("streams sign-in changes of the known kinds only", () => {
    const changes = [
      { kind: "started" },
      { kind: "link", url: "https://claude.com/a", manualUrl: null },
      { kind: "signed-in", email: "test@verdikt.invalid", plan: "max" },
      { kind: "failed", reason: "timed-out" },
      { kind: "cancelled" },
    ];
    for (const change of changes) {
      expect(signInChangeSchema.parse(change)).toEqual(change);
    }
    expect(
      signInChangeSchema.safeParse({ kind: "failed", reason: "gone" }).success,
    ).toBe(false);
  });
});

import { type AnyContractRouter, isContractProcedure } from "@orpc/contract";
import { PERMISSIONS, ROLES, type Role } from "@repo/server-contract/access";
import { serverContract } from "@repo/server-contract/index";
import { describe, expect, it } from "vitest";

import { AccessPolicy, type AccessVerdict } from "~/access/access.policy";
import { ProcedureDeclaration } from "~/access/procedure-declaration";
import { authRoles } from "~/auth/auth.roles";
import { MEMBER_ACTIONS, RolePermissions } from "~/auth/role-permissions";

const permissions = new RolePermissions();

const policy = new AccessPolicy();

const PUBLIC = ["compatibility.get", "links.accept", "links.inspect"];

const FOR_THE_OWNER_AND_ADMINS = [
  "insights.comments",
  "insights.conversations",
  "insights.filters",
  "insights.frictions",
  "insights.load",
  "insights.overview",
  "insights.skills",
  "links.createInvitation",
  "links.createReset",
  "links.revoke",
  "members.list",
  "members.remove",
  "members.resetPassword",
  "storage.previewPolicy",
  "storage.read",
  "storage.setPolicy",
];

function proceduresOf(
  router: AnyContractRouter,
  path: readonly string[] = [],
): [string, ProcedureDeclaration][] {
  return isContractProcedure(router)
    ? [[path.join("."), new ProcedureDeclaration(router)]]
    : Object.entries(router).flatMap(([key, child]) =>
        proceduresOf(child, [...path, key]),
      );
}

function answeredWith(verdict: AccessVerdict, role: Role | null): string[] {
  const viewer = role === null ? null : { permissions: permissions.of(role) };
  return proceduresOf(serverContract)
    .filter(([, { access }]) => policy.decide(access, viewer) === verdict)
    .map(([name]) => name)
    .toSorted();
}

describe("RolePermissions", () => {
  it.each(["owner", "admin"] as const)("gives the %s everything", (role) => {
    expect(permissions.of(role)).toEqual([...PERMISSIONS]);
    expect(answeredWith("allowed", role)).toHaveLength(
      proceduresOf(serverContract).length,
    );
  });

  it("gives a member no permission, and refuses them each procedure that manages the organization", () => {
    expect(permissions.of("member")).toEqual([]);
    expect(answeredWith("forbidden", "member")).toEqual(
      FOR_THE_OWNER_AND_ADMINS,
    );
  });

  it("answers a caller who is not signed in on the public procedures only", () => {
    expect(answeredWith("allowed", null)).toEqual(PUBLIC);
    expect(answeredWith("forbidden", null)).toEqual([]);
  });

  it.each(ROLES)("tells Better Auth the same of the %s", (role) => {
    const allowed = MEMBER_ACTIONS.filter(
      (action) => authRoles[role].authorize({ member: [action] }).success,
    ).map((action) => `member:${action}`);

    expect(allowed).toEqual(
      permissions.of(role).filter((name) => name.startsWith("member:")),
    );
  });
});

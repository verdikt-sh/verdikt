import { ROLES } from "@repo/server-contract/access";
import { describe, expect, it } from "vitest";

import { MEMBER_ACTIONS, RolePermissions } from "~/auth/role-permissions";

import { authRoles } from "./auth.roles";

describe("authRoles", () => {
  const permissions = new RolePermissions();

  it.each(ROLES)("tells Better Auth the same of the %s", (role) => {
    const allowed = MEMBER_ACTIONS.filter(
      (action) => authRoles[role].authorize({ member: [action] }).success,
    ).map((action) => `member:${action}`);

    expect(allowed).toEqual(
      permissions.of(role).filter((name) => name.startsWith("member:")),
    );
  });
});

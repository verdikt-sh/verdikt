import {
  PERMISSIONS,
  type Permission,
  type Role,
} from "@repo/server-contract/access";

export const MEMBER_ACTIONS = ["list", "invite", "reset", "remove"] as const;

export type MemberAction = (typeof MEMBER_ACTIONS)[number];

export const ROLE_ACTIONS = {
  owner: MEMBER_ACTIONS,
  admin: MEMBER_ACTIONS,
  member: [],
} as const satisfies Record<Role, readonly MemberAction[]>;

const ROLE_INSIGHTS = {
  owner: ["insights:read", "storage:manage"],
  admin: ["insights:read", "storage:manage"],
  member: [],
} as const satisfies Record<Role, readonly Permission[]>;

export class RolePermissions {
  public of(role: Role): Permission[] {
    const actions: readonly MemberAction[] = ROLE_ACTIONS[role];
    const insights: readonly Permission[] = ROLE_INSIGHTS[role];
    return PERMISSIONS.filter(
      (permission) =>
        insights.includes(permission) ||
        actions.some((action) => `member:${action}` === permission),
    );
  }
}

import { oc } from "@orpc/contract";

import { commonErrors } from "./errors.js";

export const ROLES = ["owner", "admin", "member"] as const;

export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "member:list",
  "member:invite",
  "member:reset",
  "member:remove",
  "insights:read",
  "storage:manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export type Access = "public" | "member" | { permission: Permission };

export interface AccessMeta {
  access: Access | null;
}

export const accessProcedure = oc.$meta<AccessMeta>({ access: null });

export const serverProcedure = accessProcedure.errors(commonErrors);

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
  "label:manage",
  "server:update",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export type Access = "public" | "member" | { permission: Permission };

export const REQUEST_BODY_LIMIT_BYTES = 8 * 1024 * 1024;

export interface AccessMeta {
  access: Access | null;
}

export interface BodyLimitOptions {
  bodyLimitBytes?: number;
}

export type ProcedureMeta = AccessMeta & BodyLimitOptions;

export const accessProcedure = oc.$meta<ProcedureMeta>({ access: null });

export const serverProcedure = accessProcedure.errors(commonErrors);

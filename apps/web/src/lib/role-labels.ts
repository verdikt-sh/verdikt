import type { ServerRole } from "@repo/sdk";

export const ROLE_LABELS: Record<ServerRole, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
};

import type { ServerConnection } from "@repo/sdk";

export type SharingHold = "none" | "unchecked" | "unreachable" | "paused";

export function sharingHoldOf(
  connection: Pick<ServerConnection, "link" | "incompatibility"> | null,
): SharingHold {
  if (connection === null) {
    return "unchecked";
  }
  if (connection.incompatibility !== null) {
    return "paused";
  }
  return connection.link === "reachable" ? "none" : connection.link;
}

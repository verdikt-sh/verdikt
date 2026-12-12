import type { ServerConnection } from "@repo/sdk";

export function readsInsights({
  account,
}: Pick<ServerConnection, "account">): boolean {
  return account.role === "owner" || account.role === "admin";
}

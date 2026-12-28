import type { ReadingHost, RunnerPlace } from "@repo/host/command/command-plan";
import type { ServerConnection } from "@repo/sdk";

export const PERSONAL = "personal";
const LEFT = "an organization you left";

export async function connectionOf(
  host: Pick<ReadingHost, "server">,
  orgId: string,
): Promise<ServerConnection | null> {
  const { connections } = await host.server.get();
  return connections.find((one) => one.orgId === orgId) ?? null;
}

export function copiedSaid(
  copies: ServerConnection["copiesConversations"],
): string {
  if (copies === null) {
    return "If its server keeps conversations, those of the task are copied to it, and no other member sees them.";
  }
  return copies
    ? "Its conversations are copied to the server, and no other member sees them."
    : "Its conversations stay on this device.";
}

export async function audienceNames(
  host: Pick<ReadingHost, "server">,
): Promise<ReadonlyMap<string, string>> {
  const { connections } = await host.server.get();
  return new Map(
    connections.map(({ orgId, organisation }) => [orgId, organisation.name]),
  );
}

export function audienceIn(
  names: ReadonlyMap<string, string>,
  orgId: string | null,
): string {
  return orgId === null ? PERSONAL : (names.get(orgId) ?? LEFT);
}

export async function audienceName(
  host: Pick<ReadingHost, "server">,
  orgId: string | null,
): Promise<string> {
  return audienceIn(await audienceNames(host), orgId);
}

export async function audienceAsked(
  at: Pick<RunnerPlace, "host" | "names" | "own">,
  asked: string | null,
): Promise<string | null> {
  if (asked === PERSONAL || asked === "none") {
    return null;
  }
  if (asked !== null) {
    return (await at.names.organization(asked)).id;
  }
  if (at.own.taskId === null) {
    return null;
  }
  const { tasks } = await at.host.task.list();
  return tasks.find(({ id }) => id === at.own.taskId)?.orgId ?? null;
}

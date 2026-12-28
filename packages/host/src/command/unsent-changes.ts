import type { RunnerPlace } from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import {
  type NamedObject,
  objectNamed,
  shortIdOf,
} from "@repo/host/command/object-names";
import type { UnsentItem } from "@repo/sdk";

export interface UnsentChange extends NamedObject {
  readonly orgId: string;
  readonly organization: string;
  readonly item: UnsentItem;
}

function changeOf(
  item: UnsentItem,
  {
    orgId,
    organization,
    rowIds,
  }: { orgId: string; organization: string; rowIds: readonly string[] },
): UnsentChange {
  const once = rowIds.filter((id) => id === item.rowId).length === 1;
  return {
    id: item.id,
    title: item.title === "" ? (item.taskTitle ?? item.kind) : item.title,
    said: once ? shortIdOf(item.rowId, rowIds) : item.id,
    also: once ? [item.rowId, shortIdOf(item.rowId, rowIds)] : [],
    orgId,
    organization,
    item,
  };
}

export async function unsentChangesOf(
  { host, names }: RunnerPlace,
  organization: string | null,
): Promise<UnsentChange[]> {
  const { connections } = await host.server.get();
  const only =
    organization === null ? null : await names.organization(organization);
  const lists = await Promise.all(
    connections
      .filter(({ orgId }) => only === null || orgId === only.id)
      .map(async ({ orgId, organisation: { name } }) => ({
        orgId,
        organization: name,
        items: (await host.sync.listUnsent({ orgId })).items,
      })),
  );
  const rowIds = lists.flatMap(({ items }) => items.map(({ rowId }) => rowId));
  return lists.flatMap(({ items, ...held }) =>
    items.map((item) => changeOf(item, { ...held, rowIds })),
  );
}

export async function unsentChangeNamed(
  at: RunnerPlace,
  word: string,
): Promise<UnsentChange> {
  return objectNamed(word, {
    kind: "change",
    list: "verdikt sync unsent",
    objects: await unsentChangesOf(at, null),
  });
}

export function refuseTooLarge(
  { item }: UnsentChange,
  what: "forget" | "send again",
): void {
  if (item.tooLarge !== null) {
    throw mistyped(
      `This document is over the size the organization keeps, so there is nothing to ${what}. Make it smaller.`,
      "verdikt sync unsent",
    );
  }
}

import type { ReadingHost } from "@repo/host/command/command-plan";
import { type NamedObject, objectNamed } from "@repo/host/command/object-names";
import type { OpenInItem } from "@repo/sdk";

export interface NamedApp extends NamedObject {
  readonly item: OpenInItem;
}

export async function appNamed(
  host: ReadingHost,
  word: string,
): Promise<NamedApp> {
  const { items } = await host.openIn.list();
  return objectNamed(word, {
    kind: "app",
    list: "verdikt open list",
    objects: items.map((item) => ({
      id: item.id,
      title: item.name,
      also: [item.id, item.kind],
      item,
    })),
  });
}

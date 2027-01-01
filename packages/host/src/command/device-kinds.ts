import { mistyped } from "@repo/host/command/command-refusal";
import {
  type DeviceKind,
  deviceKindSchema,
  type StoredItemRef,
} from "@repo/sdk";

export function deviceKindOf(word: string, help: string): DeviceKind {
  const { data = null } = deviceKindSchema.safeParse(word);
  if (data === null) {
    throw mistyped(
      `The kinds are: ${deviceKindSchema.options.join(", ")}.`,
      help,
    );
  }
  return data;
}

export function itemsNamed(
  { kind, item }: { kind: string; item: readonly string[] },
  help: string,
): StoredItemRef[] {
  const known = deviceKindOf(kind, help);
  return item.map((id) => ({ kind: known, id }));
}

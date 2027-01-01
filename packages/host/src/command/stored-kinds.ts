import { mistyped } from "@repo/host/command/command-refusal";
import {
  insightsPrunableKindSchema,
  type InsightsStoragePolicyInput,
} from "@repo/sdk";

type StoredKind = InsightsStoragePolicyInput["kind"];

export function storedKindOf(word: string, help: string): StoredKind {
  const { data = null } = insightsPrunableKindSchema.safeParse(word);
  if (data === null) {
    throw mistyped(
      `The server stores: ${insightsPrunableKindSchema.options.join(", ")}.`,
      help,
    );
  }
  return data;
}

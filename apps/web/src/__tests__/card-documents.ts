import type { CardDocuments } from "@repo/sdk";

export function cardDocuments(
  count: number,
  changes: Partial<CardDocuments> = {},
): CardDocuments {
  return {
    count,
    awayBytes: 0,
    isLoading: false,
    keptUntil: null,
    isPinned: false,
    ...changes,
  };
}

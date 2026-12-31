import { SEND_KINDS, type SendKind } from "@repo/server-contract/send-rule";

import type { StorageFull, StoredKindName } from "~/storage/storage.service";

const SENT_INTO: Readonly<Record<StoredKindName, readonly SendKind[]>> = {
  conversations: ["conversations", "side"],
  documents: ["documents"],
  comments: [],
  frictions: ["frictions"],
  "skill-uses": ["usage"],
  load: ["load"],
  "replaced-documents": [],
};

export function fullSending({ isEverything, kinds }: StorageFull): SendKind[] {
  if (isEverything) {
    return [...SEND_KINDS];
  }
  return [...new Set(kinds.flatMap((kind) => SENT_INTO[kind]))];
}

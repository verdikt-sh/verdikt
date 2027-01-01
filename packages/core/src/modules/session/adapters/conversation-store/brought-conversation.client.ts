import {
  copyNew,
  copyWholeLines,
  exists,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-files.client";
import {
  missingNeeded,
  putSideBack,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-sides.client";
import type {
  BroughtConversation,
  LocatedConversation,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";

export async function putBrought(
  { file, beside }: BroughtConversation,
  place: LocatedConversation,
): Promise<"put-back" | "incomplete"> {
  const held = new Set(beside.map(({ path }) => path));
  if (
    !(await exists(place.file)) &&
    (await missingNeeded(place.beside, held))
  ) {
    return "incomplete";
  }
  for (const side of beside) {
    await putSideBack(side.path, {
      places: place.beside,
      write: (to) => copyNew(side.file, to),
    });
  }
  await copyWholeLines(file, place.file);
  return "put-back";
}

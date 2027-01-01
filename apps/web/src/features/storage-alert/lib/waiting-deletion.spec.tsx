import { expect, it } from "vitest";

import {
  deletionText,
  movedKindsOf,
} from "~/features/storage-alert/lib/waiting-deletion";

it.each([
  ["conversations", ["conversations"]],
  ["documents", ["archived-documents"]],
  ["total", ["conversations", "archived-documents"]],
  ["load", []],
])("knows what of one's own a deletion of %s may take", (subject, kinds) => {
  expect(movedKindsOf({ subject })).toEqual(kinds);
});

it("says a single item of one's own as one", () => {
  expect(
    deletionText(
      {
        subject: "documents",
        bytes: 2_000_000,
        effectiveAt: "2027-01-06T09:00:00.000Z",
      },
      {
        organisation: "Northwind",
        own: {
          count: 1,
          bytes: 1_000_000,
          isComingBack: false,
          bringBack: () => undefined,
        },
      },
    ),
  ).toEqual({
    title: "The server of Northwind deletes 2 MB of documents on 6 January.",
    detail:
      "1 item of yours, 1 MB, is kept only there and may be among them. Bring it back to keep it.",
  });
});

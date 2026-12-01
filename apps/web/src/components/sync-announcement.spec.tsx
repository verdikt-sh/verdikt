import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { SyncAnnouncement } from "~/components/sync-announcement";

const TITLE = "Connecting shares what is already on this device";

it("announces the counts that go to everyone in the organization", () => {
  render(
    <SyncAnnouncement
      counts={{ tasks: 65, documents: 236, comments: 168 }}
      organisation={null}
    />,
  );

  const announcement = screen.getByRole("note", { name: TITLE });
  expect(announcement).toHaveTextContent(
    "Your 65 tasks, their 236 documents and 168 comments go to the server and become visible to everyone in the organization.",
  );
});

it("shows the upload to the server as its icon", () => {
  render(<SyncAnnouncement counts={null} organisation={null} />);

  expect(screen.getByRole("note", { name: TITLE }).innerHTML).toContain(
    'class="lucide lucide-cloud-upload',
  );
});

it("keeps the same box, without numbers, until the counts arrive", () => {
  const { rerender } = render(
    <SyncAnnouncement counts={null} organisation="Northwind" />,
  );
  const before = screen.getByRole("note", { name: TITLE });
  expect(before).toHaveTextContent(
    "Your tasks, their documents and comments go to the server and become visible to everyone in Northwind.",
  );

  rerender(
    <SyncAnnouncement
      counts={{ tasks: 1, documents: 1, comments: 1 }}
      organisation="Northwind"
    />,
  );

  const after = screen.getByRole("note", { name: TITLE });
  expect(after).toBe(before);
  expect(after).toHaveTextContent(
    "Your 1 task, its 1 document and 1 comment go to the server and become visible to everyone in Northwind.",
  );
});

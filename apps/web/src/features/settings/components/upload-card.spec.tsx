import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { UploadCard } from "~/features/settings/components/upload-card";

function uploadCard({
  tasks = { sent: 25, total: 65 },
  documents = { sent: 90, total: 236 },
  again = false,
} = {}) {
  render(
    <UploadCard
      organisation="Northwind"
      again={again}
      tasks={tasks}
      documents={documents}
      percent={38}
    />,
  );
  return screen.getByRole("status", { name: "Uploading" });
}

it("says where the work goes and how far it is", () => {
  const card = uploadCard();

  expect(card).toHaveTextContent("Uploading your work to Northwind");
  expect(card).toHaveTextContent("38%");
  expect(
    screen.getByRole("progressbar", {
      name: "Uploading your work to Northwind",
    }),
  ).toHaveValue(38);
});

it("counts what is sent and says work can go on", () => {
  const card = uploadCard();

  expect(card).toHaveTextContent(
    "25 of 65 tasks · 90 of 236 documents, with their comments. Keep working: everything is written to this device first.",
  );
});

it("counts in the singular and groups thousands", () => {
  const card = uploadCard({
    tasks: { sent: 0, total: 1 },
    documents: { sent: 1000, total: 1200 },
  });

  expect(card).toHaveTextContent("0 of 1 task · 1,000 of 1,200 documents,");
});

it("says why it sends the work again, and counts only once it knows what is missing", () => {
  const card = uploadCard({
    tasks: { sent: 0, total: 0 },
    documents: { sent: 0, total: 0 },
    again: true,
  });

  expect(card).toHaveTextContent("Sending your work to Northwind again");
  expect(card).toHaveTextContent(
    "Its server was restored from a backup, so this device sends it what it holds. Keep working",
  );
});

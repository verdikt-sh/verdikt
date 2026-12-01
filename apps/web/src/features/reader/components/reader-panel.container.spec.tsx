import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { settleWithoutAct } from "~/__tests__/settle-without-act";
import { ReaderPanelContainer } from "~/features/reader/reader-panel.container";

const onScreen = vi.hoisted(() => ({
  memberDocuments: true as boolean | null,
}));

vi.mock("~/hooks/use-task-on-screen", () => ({
  useOnMemberDocuments: () => onScreen.memberDocuments,
}));

vi.mock("~/features/reader/components/panel/member-panel", () => ({
  MemberPanel: () => <p>Léa's documents</p>,
}));

vi.mock("~/features/reader/components/panel/panel", () => ({
  Panel: () => <p>My documents</p>,
}));

beforeEach(() => {
  onScreen.memberDocuments = true;
});

it("shows the panel as soon as its code is in, without the wait React puts on revealing suspended content", async () => {
  render(<ReaderPanelContainer />);
  await import("~/features/reader/components/panel/member-panel");

  await settleWithoutAct();

  expect(screen.getByText("Léa's documents")).toBeVisible();
});

it("shows no documents while it does not know yet whether they are the member's or the task's own", async () => {
  onScreen.memberDocuments = null;
  render(<ReaderPanelContainer />);
  await import("~/features/reader/components/panel/member-panel");
  await import("~/features/reader/components/panel/panel");

  await settleWithoutAct();

  expect(screen.queryByText("Léa's documents")).not.toBeInTheDocument();
  expect(screen.queryByText("My documents")).not.toBeInTheDocument();
});

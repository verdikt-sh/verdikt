import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { AlreadyConnected } from "~/features/server/components/already-connected";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

type Props = Parameters<typeof AlreadyConnected>[0];

const ALEX = {
  name: "Alex Martin",
  email: "alex@northwind.dev",
  role: "member",
} as const;

function renderCard(props: Partial<Props> = {}) {
  const onBack = vi.fn();
  const onOpenSettings = vi.fn();
  render(
    <AlreadyConnected
      kind="invitation"
      organisation="Northwind"
      host="verdikt.northwind.dev"
      invitedBy="Lena Park"
      email={null}
      member={ALEX}
      onBack={onBack}
      onOpenSettings={onOpenSettings}
      {...props}
    />,
  );
  return { onBack, onOpenSettings };
}

it("says who this Mac is connected as for an invitation, the way the mockup does", () => {
  renderCard();

  expect(
    screen.getByRole("heading", { name: "You're already in Northwind" }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/Lena Park invited someone to Northwind on/u),
  ).toHaveTextContent(
    "Lena Park invited someone to Northwind on verdikt.northwind.dev. This Mac is connected to it as:",
  );
  expect(screen.getByText("Alex Martin")).toBeInTheDocument();
  expect(screen.getByText("alex@northwind.dev")).toBeInTheDocument();
  expect(screen.getByText("Member")).toBeInTheDocument();
  expect(
    screen.getByText(
      "To join as someone else, disconnect first in Settings › Organization. Alex's tasks then come back to Personal on this Mac.",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
});

it.each([
  { kind: "invitation", invitedBy: null },
  { kind: "first-admin", invitedBy: "Lena Park" },
] as const)(
  "names only the organisation and its host for a $kind link without who invited",
  (link) => {
    renderCard(link);

    expect(
      screen.getByRole("heading", { name: "You're already in Northwind" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/This link is for Northwind on/u),
    ).toHaveTextContent(
      "This link is for Northwind on verdikt.northwind.dev. This Mac is connected to it as:",
    );
  },
);

it("says a reset link is for another account, and whose password it resets", () => {
  renderCard({ kind: "reset", email: "sam@northwind.dev" });

  expect(
    screen.getByRole("heading", {
      name: "This reset link is for another account",
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "It resets the password of sam@northwind.dev. This Mac is connected to Northwind as:",
    ),
  ).toBeInTheDocument();
});

it("shows the email alone and says your tasks when the member has no name", () => {
  renderCard({ member: { ...ALEX, name: null, role: "admin" } });

  expect(screen.getAllByText("alex@northwind.dev")).not.toHaveLength(0);
  expect(screen.getByText("Admin")).toBeInTheDocument();
  expect(
    screen.getByText(
      "To join as someone else, disconnect first in Settings › Organization. Your tasks then come back to Personal on this Mac.",
    ),
  ).toBeInTheDocument();
});

it("puts the focus on Back to Verdikt, and goes back on Enter or the confirm shortcut", () => {
  const { onBack } = renderCard();
  const back = screen.getByRole("button", { name: /Back to Verdikt/u });

  expect(back).toHaveFocus();

  fireEvent.click(back);
  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });

  expect(onBack).toHaveBeenCalledTimes(2);
});

it("opens Settings › Organization", () => {
  const { onBack, onOpenSettings } = renderCard();

  fireEvent.click(
    screen.getByRole("button", { name: "Open Settings › Organization" }),
  );

  expect(onOpenSettings).toHaveBeenCalledOnce();
  expect(onBack).not.toHaveBeenCalled();
});

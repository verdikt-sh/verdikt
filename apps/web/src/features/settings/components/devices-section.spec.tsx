import type { Device } from "@repo/sdk";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { ConfirmFocus } from "~/components/confirm-dialog";
import { DevicesSection } from "~/features/settings/components/devices-section";

const THIS_MAC: Device = {
  id: "this-device",
  name: "MacBook Pro 14″",
  appVersion: "0.1.0",
  signedInAt: "2026-11-02T09:00:00.000Z",
  lastActiveAt: "2026-11-02T09:00:00.000Z",
  current: true,
};

const MAC_MINI: Device = {
  id: "mac-mini",
  name: "Mac mini (office)",
  appVersion: "0.1.0",
  signedInAt: "2026-10-14T09:00:00.000Z",
  lastActiveAt: "2026-11-11T09:00:00.000Z",
  current: false,
};

const IMAC: Device = { ...MAC_MINI, id: "imac", name: "iMac" };

const LISTED_AT = Date.parse("2026-11-14T09:00:00.000Z");

function renderDevices(devices: Device[]) {
  const onSignOut = vi.fn<(device: Device, focus: ConfirmFocus) => void>();
  render(
    <DevicesSection
      devices={devices}
      listedAt={LISTED_AT}
      onSignOut={onSignOut}
    />,
  );
  return { onSignOut };
}

function rowOf(name: string): HTMLElement {
  const [row] = screen
    .getAllByRole("listitem")
    .filter((item) => within(item).queryByText(name) !== null);
  if (row === undefined) throw new Error(`no row for ${name}`);
  return row;
}

it("names the section and says how long a sign-in lasts", () => {
  renderDevices([THIS_MAC]);

  expect(
    screen.getByRole("region", { name: "Your signed-in devices" }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "A sign-in lasts 90 days and is kept in the system keychain or keyring.",
    ),
  ).toBeInTheDocument();
});

it("marks this device, with its version and the day it signed in, and no Sign out", () => {
  renderDevices([THIS_MAC, MAC_MINI]);

  const row = rowOf("MacBook Pro 14″");
  expect(row).toHaveTextContent("Verdikt 0.1.0 · signed in 2 Nov");
  expect(within(row).getByText("This device")).toBeInTheDocument();
  expect(within(row).queryByRole("button")).not.toBeInTheDocument();
});

it("says when another device was last active, and asks to sign it out on Sign out", () => {
  const { onSignOut } = renderDevices([THIS_MAC, MAC_MINI]);

  const row = rowOf("Mac mini (office)");
  expect(row).toHaveTextContent(
    "Verdikt 0.1.0 · last active 3d ago · signed in 14 Oct",
  );
  expect(within(row).queryByText("This device")).not.toBeInTheDocument();
  const signOut = within(row).getByRole("button", { name: /Sign out/ });
  fireEvent.click(signOut);

  expect(onSignOut).toHaveBeenCalledExactlyOnceWith(MAC_MINI, {
    opener: signOut,
    moveOn: expect.any(Function),
  });
});

it("moves the focus on to the next device's Sign out once one is signed out", () => {
  const { onSignOut } = renderDevices([THIS_MAC, MAC_MINI, IMAC]);
  fireEvent.click(
    screen.getByRole("button", { name: "Sign out Mac mini (office)" }),
  );

  onSignOut.mock.calls[0]?.[1].moveOn();

  expect(screen.getByRole("button", { name: "Sign out iMac" })).toHaveFocus();
});

it("moves the focus on to the section's title once the last other device is signed out", () => {
  const { onSignOut } = renderDevices([THIS_MAC, MAC_MINI]);
  fireEvent.click(
    screen.getByRole("button", { name: "Sign out Mac mini (office)" }),
  );

  onSignOut.mock.calls[0]?.[1].moveOn();

  expect(
    screen.getByRole("heading", { name: "Your signed-in devices" }),
  ).toHaveFocus();
});

it.each([
  ["2026-11-14T08:56:00.000Z", "4m ago"],
  ["2026-11-14T07:00:00.000Z", "2h ago"],
  ["2026-11-14T08:59:50.000Z", "now"],
  ["2026-08-14T09:00:00.000Z", "3mo ago"],
])("says a device last active at %s was active %s", (lastActiveAt, said) => {
  renderDevices([{ ...MAC_MINI, lastActiveAt }]);

  expect(rowOf("Mac mini (office)")).toHaveTextContent(`last active ${said}`);
});

it("calls a device the server knows no name of an unnamed device, without a version", () => {
  renderDevices([
    THIS_MAC,
    { ...MAC_MINI, id: "unnamed", name: null, appVersion: null },
  ]);

  const row = rowOf("Unnamed device");
  expect(row).toHaveTextContent(
    "Unnamed devicelast active 3d ago · signed in 14 Oct",
  );
  expect(
    within(row).getByRole("button", { name: "Sign out Unnamed device" }),
  ).toBeInTheDocument();
});

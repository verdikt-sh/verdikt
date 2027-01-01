import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import {
  fakeStorage,
  storageChoices,
  storageOverview,
  storedItem,
} from "~/__tests__/device-storage";
import { renderStorage, stubStorageScreen } from "~/__tests__/storage-screens";

const host = vi.hoisted(() => {
  const nothing: { deviceStorage: object } = { deviceStorage: {} };
  return nothing;
});

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const { preferencesShowing } = await import("~/__tests__/server-state");
  return fakeHost({
    get deviceStorage() {
      return host.deviceStorage;
    },
    server: { get: () => Promise.resolve({ connections: [], shown: null }) },
    preference: { get: () => Promise.resolve(preferencesShowing(null)) },
  });
});

beforeEach(() => stubStorageScreen({ clientWidth: 360 }));

it("says the size and the last use under the name where the columns do not fit, and still sorts by them", async () => {
  host.deviceStorage = fakeStorage(
    {
      choices: storageChoices(),
      overview: storageOverview(),
      items: [
        storedItem({
          bytes: 2_200_000_000,
          lastUsedAt: "2020-01-01T10:00:00Z",
        }),
        storedItem({ id: "two", name: "Fix the header", bytes: 5_000_000 }),
      ],
    },
    {},
  );
  const { search } = renderStorage("/settings/storage/browse?scope=default");

  const row = await screen.findByRole("row", { name: /Plan the limiter/u });
  const cells = within(row).getAllByRole("cell");
  expect(cells).toHaveLength(4);
  expect(cells[1]).toHaveTextContent(
    /^Plan the limiter2\.2 GB · [\d,]+ days ago$/u,
  );
  expect(
    within(screen.getByRole("row", { name: /Fix the header/u })).getAllByRole(
      "cell",
    )[1],
  ).toHaveTextContent(/^Fix the header5 MB$/u);
  expect(screen.getAllByRole("columnheader")).toHaveLength(4);

  fireEvent.click(screen.getByRole("button", { name: "Last used" }));

  await waitFor(() => {
    expect(search()).toMatchObject({ sort: "used" });
  });
  expect(screen.getByRole("button", { name: "Last used" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

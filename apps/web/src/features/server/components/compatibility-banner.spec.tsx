import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  COMPATIBILITY_GUIDE_URL,
  RELEASES_URL,
  SERVER_UPDATE_GUIDE_URL,
} from "~/config/links";
import { CompatibilityBanner } from "~/features/server/components/compatibility-banner";

const open = vi.fn();

beforeEach(() => {
  open.mockReset();
  vi.stubGlobal("open", open);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderBanner(
  outdated: "app" | "server",
  overrides: {
    checking?: boolean;
    onCheck?: () => void;
    onUpdate?: () => void;
    updating?: boolean;
  } = {},
) {
  render(
    <CompatibilityBanner
      pause={
        outdated === "app"
          ? {
              outdated,
              version: "0.1.0",
              neededVersion: "0.4.0",
              organisation: "Northwind",
            }
          : {
              outdated,
              version: "0.2.3",
              neededVersion: "0.3.0",
              organisation: "Northwind",
            }
      }
      checking={overrides.checking ?? false}
      onCheck={overrides.onCheck ?? (() => undefined)}
      onUpdate={overrides.onUpdate ?? null}
      updating={overrides.updating ?? false}
    />,
  );
}

function buttonNames(): string[] {
  return screen
    .getAllByRole("button")
    .map((button) => button.textContent ?? "");
}

it("asks to update the app when the server needs a newer one, as a warning that wraps", () => {
  renderBanner("app");

  const banner = screen.getByRole("alert");
  expect(banner).toHaveAttribute("data-tone", "warning");
  expect(banner).toHaveAttribute("data-fit", "wrap");
  expect(banner).toHaveTextContent(
    "Update Verdikt to 0.4.0 or later to sync with Northwind. This version, 0.1.0, no longer talks to its server. Sharing is paused; you keep working on this device.",
  );
  expect(buttonNames()).toEqual(["Get 0.4.0", "Docs", "Check again"]);
});

it("asks for the server to be updated when it is older than the app needs", () => {
  renderBanner("server");

  expect(screen.getByRole("alert")).toHaveTextContent(
    "Northwind's server needs an update to 0.3.0 or later. It runs 0.2.3, which this Verdikt no longer talks to. Sharing is paused; you keep working on this device.",
  );
  expect(buttonNames()).toEqual(["Update guide", "Docs", "Check again"]);
});

it.each([
  { outdated: "app", name: "Get 0.4.0", url: RELEASES_URL },
  { outdated: "server", name: "Update guide", url: SERVER_UPDATE_GUIDE_URL },
  { outdated: "app", name: "Docs", url: COMPATIBILITY_GUIDE_URL },
  { outdated: "server", name: "Docs", url: COMPATIBILITY_GUIDE_URL },
] as const)(
  "opens “$name” outside the app when the $outdated is too old",
  ({ outdated, name, url }) => {
    renderBanner(outdated);

    fireEvent.click(screen.getByRole("button", { name }));

    expect(open).toHaveBeenCalledExactlyOnceWith(url, "_blank", "noopener");
  },
);

it("checks again on demand", () => {
  const onCheck = vi.fn();
  renderBanner("app", { onCheck });

  fireEvent.click(screen.getByRole("button", { name: "Check again" }));

  expect(onCheck).toHaveBeenCalledOnce();
  expect(open).not.toHaveBeenCalled();
});

it("greys out Check again while a check runs", () => {
  renderBanner("app", { checking: true });

  expect(screen.getByRole("button", { name: "Check again" })).toBeDisabled();
});

it("lets an admin update the server that is too old from the banner", () => {
  const onUpdate = vi.fn();
  renderBanner("server", { onUpdate });
  expect(buttonNames()).toEqual(["Update server", "Docs", "Check again"]);

  fireEvent.click(screen.getByRole("button", { name: "Update server" }));

  expect(onUpdate).toHaveBeenCalledOnce();
  expect(open).not.toHaveBeenCalled();
});

it("does not let the update start twice", () => {
  renderBanner("server", { onUpdate: vi.fn(), updating: true });

  expect(screen.getByRole("button", { name: "Updating…" })).toBeDisabled();
});

it("keeps the way to the newer app when the app is the one too old", () => {
  renderBanner("app", { onUpdate: vi.fn() });

  expect(buttonNames()).toEqual(["Get 0.4.0", "Docs", "Check again"]);
});

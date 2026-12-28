import type { UpdateBlock } from "@repo/sdk/electron-bridge";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NewerReleaseNotice } from "~/features/sidebar/components/newer-release-notice";

const host = vi.hoisted(() => ({
  ready: null as string | null,
  blocked: null as UpdateBlock | null,
  listeners: new Set<() => void>(),
  requestUpdate: vi.fn<(version: string) => void>(),
  installUpdate: vi.fn<() => void>(),
  moveToApplications: vi.fn<() => void>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost(
    {},
    {
      requestUpdate: host.requestUpdate,
      installUpdate: host.installUpdate,
      moveToApplications: host.moveToApplications,
      updateReady: () => host.ready,
      updateBlocked: () => host.blocked,
      onUpdateReady: (listener) => {
        host.listeners.add(listener);
        return () => {
          host.listeners.delete(listener);
        };
      },
      onUpdateBlocked: (listener) => {
        host.listeners.add(listener);
        return () => {
          host.listeners.delete(listener);
        };
      },
    },
  );
});

const RELEASE = {
  version: "0.3.0",
  url: "https://github.com/verdikt-sh/verdikt/releases/tag/v0.3.0",
  breaking: { changes: [], isComplete: true },
};

function becomeReady(version: string): void {
  act(() => {
    host.ready = version;
    for (const listener of host.listeners) {
      listener();
    }
  });
}

function becomeBlocked(block: UpdateBlock = "outside-applications"): void {
  act(() => {
    host.blocked = block;
    for (const listener of host.listeners) {
      listener();
    }
  });
}

beforeEach(() => {
  host.blocked = null;
  host.ready = null;
  host.listeners.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  host.requestUpdate.mockReset();
  host.installUpdate.mockReset();
  host.moveToApplications.mockReset();
});

it("names the newer version", () => {
  render(<NewerReleaseNotice release={RELEASE} />);

  expect(screen.getByText("Verdikt 0.3.0 is out")).toBeInTheDocument();
});

it("opens the release's page in the browser", async () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  render(<NewerReleaseNotice release={RELEASE} />);

  await userEvent.click(screen.getByRole("button", { name: "View release" }));

  expect(open).toHaveBeenCalledWith(RELEASE.url, "_blank", "noopener");
});

it("asks the host to download the newer version", () => {
  render(<NewerReleaseNotice release={RELEASE} />);

  expect(host.requestUpdate).toHaveBeenCalledWith("0.3.0");
});

it("offers to restart once the host has downloaded that version", async () => {
  render(<NewerReleaseNotice release={RELEASE} />);

  becomeReady("0.3.0");
  await userEvent.click(
    screen.getByRole("button", { name: "Restart to update" }),
  );

  expect(screen.getByText("Verdikt 0.3.0 is ready")).toBeInTheDocument();
  expect(host.installUpdate).toHaveBeenCalledOnce();
});

it("shows the breaking changes before it restarts, and can be left", async () => {
  render(
    <NewerReleaseNotice
      release={{
        ...RELEASE,
        breaking: {
          changes: [{ version: "0.3.0", text: "<b>flows</b> move" }],
          isComplete: true,
        },
      }}
    />,
  );
  becomeReady("0.3.0");

  expect(screen.getByText("It has breaking changes.")).toBeInTheDocument();
  await userEvent.click(
    screen.getByRole("button", { name: "Restart to update" }),
  );
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("<b>flows</b> move")).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

  expect(host.installUpdate).not.toHaveBeenCalled();
});

it("asks to read the notes first when a release in between could not be read", async () => {
  render(
    <NewerReleaseNotice
      release={{ ...RELEASE, breaking: { changes: [], isComplete: false } }}
    />,
  );
  becomeReady("0.3.0");
  await userEvent.click(
    screen.getByRole("button", { name: "Restart to update" }),
  );
  const dialog = await screen.findByRole("dialog");
  expect(
    within(dialog).getByText(/^Not every release in between/u),
  ).toBeInTheDocument();
  await userEvent.click(
    within(dialog).getByRole("button", { name: /^Restart to update/u }),
  );

  expect(host.installUpdate).toHaveBeenCalledOnce();
});

it("keeps the release's page while another version is downloaded", () => {
  render(<NewerReleaseNotice release={RELEASE} />);

  becomeReady("0.2.9");

  expect(
    screen.getByRole("button", { name: "View release" }),
  ).toBeInTheDocument();
});

it("says the app must move to Applications to update, and moves it", async () => {
  render(<NewerReleaseNotice release={RELEASE} />);

  becomeBlocked();
  await userEvent.click(
    screen.getByRole("button", { name: "Move to Applications" }),
  );

  expect(screen.getByText("Verdikt 0.3.0 is out")).toBeInTheDocument();
  expect(
    screen.getByText("Move Verdikt to Applications to update automatically."),
  ).toBeInTheDocument();
  expect(host.moveToApplications).toHaveBeenCalledOnce();
});

it("keeps the release's page as a fallback while the app cannot update in place", async () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  render(<NewerReleaseNotice release={RELEASE} />);

  becomeBlocked();
  await userEvent.click(screen.getByRole("button", { name: "View release" }));

  expect(open).toHaveBeenCalledWith(RELEASE.url, "_blank", "noopener");
  expect(host.moveToApplications).not.toHaveBeenCalled();
});

it("only tells of the release when the build does not update itself", () => {
  render(<NewerReleaseNotice release={RELEASE} />);

  becomeBlocked("notice-only");

  expect(
    screen.getByRole("button", { name: "View release" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Move to Applications" }),
  ).not.toBeInTheDocument();
});

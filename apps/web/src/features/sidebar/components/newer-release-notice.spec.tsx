import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NewerReleaseNotice } from "~/features/sidebar/components/newer-release-notice";

const host = vi.hoisted(() => ({
  ready: null as string | null,
  listeners: new Set<() => void>(),
  requestUpdate: vi.fn<(version: string) => void>(),
  installUpdate: vi.fn<() => void>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost(
    {},
    {
      requestUpdate: host.requestUpdate,
      installUpdate: host.installUpdate,
      updateReady: () => host.ready,
      onUpdateReady: (listener) => {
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
};

function becomeReady(version: string): void {
  act(() => {
    host.ready = version;
    for (const listener of host.listeners) {
      listener();
    }
  });
}

beforeEach(() => {
  host.ready = null;
  host.listeners.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  host.requestUpdate.mockReset();
  host.installUpdate.mockReset();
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

it("keeps the release's page while another version is downloaded", () => {
  render(<NewerReleaseNotice release={RELEASE} />);

  becomeReady("0.2.9");

  expect(
    screen.getByRole("button", { name: "View release" }),
  ).toBeInTheDocument();
});

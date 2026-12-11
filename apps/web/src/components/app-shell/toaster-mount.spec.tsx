import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { loadSonner, notifySaveRefused } from "~/lib/notify";

afterEach(() => {
  vi.restoreAllMocks();
});

it("mounts no toaster until a notice is asked for, then shows the notice asked before it mounted", async () => {
  render(<ToasterMount />);
  expect(
    screen.queryByRole("region", { name: "Notifications" }),
  ).not.toBeInTheDocument();

  act(() => {
    notifySaveRefused(null);
  });
  await act(() => loadSonner());

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("region", { name: "Notifications" }),
  ).toBeInTheDocument();
});

it("renders nothing and keeps the page up when the toasts cannot load", async () => {
  vi.resetModules();
  vi.doMock("~/components/ui/sonner", () => {
    throw new Error("chunk not found");
  });
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const fresh = {
    mount: await import("~/components/app-shell/toaster-mount"),
    notify: await import("~/lib/notify"),
  };
  render(
    <main>
      <p>The page</p>
      <fresh.mount.ToasterMount />
    </main>,
  );

  act(() => {
    fresh.notify.notifySaveRefused(null);
  });

  await vi.waitFor(() => {
    expect(logged).toHaveBeenCalledOnce();
  });
  await act(() => fresh.notify.loadSonner());
  expect(screen.getByText("The page")).toBeInTheDocument();
  expect(
    screen.queryByRole("region", { name: "Notifications" }),
  ).not.toBeInTheDocument();
  vi.doUnmock("~/components/ui/sonner");
});

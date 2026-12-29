import type { ToolDetail, ToolSummary } from "@repo/sdk";
import type {
  AddNotifierToolInput,
  NotificationPlaces,
} from "@repo/sdk/notification";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import {
  notificationPlaces,
  notifierTool,
  offeredNotifier,
} from "~/__tests__/notifiers";
import { toolDetail, toolSummary } from "~/__tests__/tools";
import { ToolNotifications } from "~/features/tools/components/tool-notifications";

const host = vi.hoisted(() => ({
  places: vi.fn<() => Promise<NotificationPlaces>>(),
  addTool:
    vi.fn<
      (input: AddNotifierToolInput) => Promise<{ outcome: "added" | "changed" }>
    >(),
  removeTool: vi.fn<(input: unknown) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ notification: host });
});

const PHONE = toolSummary({
  name: "phone/notify",
  level: "personal",
  repoName: null,
  notifier: true,
  trust: "new",
});

const ON = notificationPlaces({ tools: [notifierTool()] });

const OFF = notificationPlaces({ offered: [offeredNotifier()] });

beforeEach(() => {
  host.places.mockReset().mockResolvedValue(OFF);
  host.addTool.mockReset().mockResolvedValue({ outcome: "added" });
  host.removeTool.mockReset().mockResolvedValue(null);
});

function renderSection(
  tool: ToolSummary = PHONE,
  detail: ToolDetail | null = toolDetail(tool),
) {
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => <ToolNotifications tool={tool} detail={detail} />,
    }),
    history: createMemoryHistory(),
  });
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

async function readySwitch(): Promise<HTMLElement> {
  const found = await screen.findByRole("switch", {
    name: "Send notifications to this tool",
  });
  await vi.waitFor(() => {
    expect(found).toBeEnabled();
  });
  return found;
}

it("turns on with the version on screen, then links to its settings", async () => {
  renderSection();
  const toggle = await readySwitch();
  expect(toggle).not.toBeChecked();
  expect(toggle).toHaveAccessibleDescription(
    "Turning it on trusts the script as it is now.",
  );

  host.places.mockResolvedValue(ON);
  fireEvent.click(toggle);

  expect(await screen.findByRole("link", { name: "Settings" })).toHaveAttribute(
    "href",
    "/settings/notifications/tools/phone/notify",
  );
  expect(toggle).toBeChecked();
  expect(host.addTool).toHaveBeenCalledWith({
    name: "phone/notify",
    fingerprint: "one",
  });
});

it("stays off when the script is no longer the one on screen, and says so", async () => {
  host.addTool.mockResolvedValue({ outcome: "changed" });
  renderSection();
  const toggle = await readySwitch();

  fireEvent.click(toggle);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    /nothing was trusted/u,
  );
  expect(toggle).not.toBeChecked();
});

it("trusts a changed script again without turning anything off", async () => {
  host.places.mockResolvedValue(ON);
  renderSection({ ...PHONE, trust: "changed" });

  fireEvent.click(
    await screen.findByRole("button", { name: "Trust this version" }),
  );

  await vi.waitFor(() => {
    expect(host.addTool).toHaveBeenCalledWith({
      name: "phone/notify",
      fingerprint: "one",
    });
  });
  expect(await readySwitch()).toBeChecked();
  expect(host.removeTool).not.toHaveBeenCalled();
});

it("turns off at once, and back on when the host refuses", async () => {
  host.places.mockResolvedValue(ON);
  const answer = Promise.withResolvers<null>();
  host.removeTool.mockReturnValue(answer.promise);
  renderSection({ ...PHONE, trust: "trusted" });
  const toggle = await readySwitch();
  expect(toggle).toBeChecked();
  expect(toggle).toHaveAccessibleDescription("When you are away.");

  fireEvent.click(toggle);
  await vi.waitFor(() => {
    expect(toggle).not.toBeChecked();
  });
  answer.reject(new Error("refused"));

  await vi.waitFor(() => {
    expect(toggle).toBeChecked();
  });
});

it("cannot turn on before the script is read", async () => {
  renderSection(PHONE, null);
  const toggle = await screen.findByRole("switch", {
    name: "Send notifications to this tool",
  });
  await vi.waitFor(() => {
    expect(host.places).toHaveBeenCalled();
  });

  expect(toggle).toBeDisabled();
});

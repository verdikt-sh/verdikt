import type { ToolDetail, ToolGroups } from "@repo/sdk";
import { QueryClient } from "@tanstack/react-query";
import { screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { renderAt } from "~/__tests__/render-at";
import { toolDetail, toolGroups, toolSummary } from "~/__tests__/tools";
import {
  PanelSlot,
  PanelSlotProvider,
} from "~/components/app-shell/panel-slot";
import { ToolScript } from "~/features/reader/components/tool-script";

const host = vi.hoisted(() => ({
  groups: vi.fn<() => Promise<ToolGroups>>(),
  get: vi.fn<() => Promise<ToolDetail | null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    tool: { groups: () => host.groups(), get: () => host.get() },
  });
});

const ADD = toolSummary({ name: "add" });

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  for (const size of ["clientHeight", "clientWidth"] as const) {
    vi.spyOn(HTMLElement.prototype, size, "get").mockReturnValue(400);
  }
  HTMLElement.prototype.scrollTo = vi.fn();
  host.groups.mockResolvedValue(toolGroups({ platform: [ADD] }));
});

function renderScript(): void {
  renderAt({
    path: "/flows/tools/$",
    at: "/flows/tools/add",
    queryClient: new QueryClient(),
    screen: (
      <PanelSlotProvider>
        <header>
          <PanelSlot />
        </header>
        <ToolScript />
      </PanelSlotProvider>
    ),
  });
}

function highlighted(): (string | null)[] {
  return screen
    .getAllByText(
      (_, element) => element?.hasAttribute("data-highlighted") === true,
    )
    .map((line) => line.textContent);
}

it("reads the script of the tool on screen, with the lines that say its secrets and when it asks marked", async () => {
  host.get.mockResolvedValue(
    toolDetail(ADD, {
      source:
        "# Add a client.\n# secrets: [MY_API_KEY]\n# confirm: true\necho done\n",
    }),
  );
  renderScript();

  expect(await screen.findByRole("document")).toHaveTextContent("echo done");
  expect(screen.getByRole("banner")).toHaveTextContent("add.sh");
  await waitFor(() => {
    expect(highlighted()).toEqual([
      "2# secrets: [MY_API_KEY]",
      "3# confirm: true",
    ]);
  });
});

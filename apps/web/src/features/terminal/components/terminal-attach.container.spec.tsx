import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { StrictMode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { fakeTerminalHandle } from "~/__tests__/fake-terminal-handle";

const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";
const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

const host = vi.hoisted(() => ({
  attach: vi.fn<(terminalId: string) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost(
    {},
    { attachHostTerminal: (terminalId) => host.attach(terminalId) as never },
  );
});

beforeEach(() => {
  sessionStorage.clear();
  vi.resetModules();
  host.attach.mockReset();
  host.attach.mockImplementation(async (terminalId) =>
    fakeTerminalHandle(terminalId),
  );
});

async function renderNewPage(
  ...left: { terminalId: string; place: string }[]
): Promise<void> {
  sessionStorage.setItem("verdikt:terminal-ids", JSON.stringify(left));
  const { TerminalAttachContainer } =
    await import("~/features/terminal/terminal-attach.container");
  render(
    <StrictMode>
      <QueryClientProvider client={new QueryClient()}>
        <TerminalAttachContainer />
      </QueryClientProvider>
    </StrictMode>,
  );
}

it("attaches every terminal the last page left, whatever screen it opens on", async () => {
  await renderNewPage(
    { terminalId: "t1", place: SESSION_ID },
    { terminalId: "t2", place: TASK_ID },
  );

  const attached = new Set(host.attach.mock.calls.map(([id]) => id));
  expect(attached).toEqual(new Set(["t1", "t2"]));
});

it("attaches nothing when the last page left no terminal", async () => {
  await renderNewPage();

  expect(host.attach).not.toHaveBeenCalled();
});

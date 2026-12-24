import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { KeptScreenContainer } from "~/features/terminal/kept-screen.container";

const SESSION = "0190a4c0-0000-7000-9000-000000000003";

const host = vi.hoisted(() => ({
  lastScreen: vi.fn<(input: unknown) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    session: { lastScreen: (input) => host.lastScreen(input) },
  });
});

it("reads the last screen of the session it is given, whatever the page it is on", async () => {
  host.lastScreen.mockResolvedValue(null);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <KeptScreenContainer sessionId={SESSION} />
    </QueryClientProvider>,
  );

  await vi.waitFor(() => {
    expect(host.lastScreen).toHaveBeenCalledWith({ sessionId: SESSION });
  });
});

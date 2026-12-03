import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { ServerBanner } from "~/features/server/components/server-banner";

it("says the server cannot be reached, and that the work stays on this device", () => {
  render(
    <ServerBanner
      server="verdikt.northwind.dev"
      retrying={false}
      onRetry={vi.fn()}
    />,
  );

  const banner = screen.getByRole("status");
  expect(banner).toHaveAttribute("data-tone", "warning");
  expect(banner).toHaveTextContent(
    "Can't reach verdikt.northwind.dev. Your work is saved on this device and syncs when the server is back.",
  );
});

it("retries on Retry", () => {
  const onRetry = vi.fn();
  render(
    <ServerBanner
      server="verdikt.northwind.dev"
      retrying={false}
      onRetry={onRetry}
    />,
  );

  fireEvent.click(screen.getByRole("button", { name: "Retry" }));

  expect(onRetry).toHaveBeenCalledOnce();
});

it("greys Retry out while it retries", () => {
  render(
    <ServerBanner server="verdikt.northwind.dev" retrying onRetry={vi.fn()} />,
  );

  expect(screen.getByRole("button", { name: "Retry" })).toBeDisabled();
});

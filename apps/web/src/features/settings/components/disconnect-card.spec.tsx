import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { DisconnectCard } from "~/features/settings/components/disconnect-card";

it("says Disconnect brings the app back to solo, and asks for it on its button", () => {
  const onDisconnect = vi.fn<() => void>();
  render(<DisconnectCard onDisconnect={onDisconnect} />);

  expect(screen.getByRole("group", { name: "Disconnect" })).toHaveTextContent(
    "Verdikt goes back to solo mode. What you made stays on this device.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));

  expect(onDisconnect).toHaveBeenCalledOnce();
});

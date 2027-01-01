import { expect, it, vi } from "vitest";

import { notifyNotBack } from "~/lib/brought-back";
import { notifyUntilDismissed } from "~/lib/notify";

vi.mock("~/lib/notify", () => ({ notifyUntilDismissed: vi.fn() }));

function stayed(...reasons: ("open" | "unreachable")[]) {
  return reasons.map((reason, at) => ({
    ref: { kind: "conversations" as const, id: String(at) },
    reason,
  }));
}

it("says nothing when everything came back", () => {
  notifyNotBack({ missing: [], stayed: [] });

  expect(notifyUntilDismissed).not.toHaveBeenCalled();
});

it("asks to check the server only when the server was out of reach", () => {
  notifyNotBack({ missing: [], stayed: stayed("open", "open") });

  expect(notifyUntilDismissed).toHaveBeenLastCalledWith(
    "DEVICE_STORAGE.NOT_BACK",
    {
      about: "device-storage",
      values: {
        items: "2 items",
        why: expect.stringMatching(/^Still in use .*, then try again\.$/u),
      },
    },
  );

  notifyNotBack({ missing: [], stayed: stayed("open", "unreachable") });

  expect(notifyUntilDismissed).toHaveBeenLastCalledWith(
    "DEVICE_STORAGE.NOT_BACK",
    {
      about: "device-storage",
      values: {
        items: "2 items",
        why: expect.stringContaining("Check that it answers"),
      },
    },
  );
});

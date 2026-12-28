import { describe, expect, it, vi } from "vitest";

import { versionOf } from "~/server-update/test-utils/server-update-contract";

import { ComposeServerUpdateAdapter } from "./compose-server-update.adapter";

describe("ComposeServerUpdateAdapter", () => {
  it("says the updater cannot be reached when none runs", async () => {
    const updates = new ComposeServerUpdateAdapter({
      updaterOrigin: "http://127.0.0.1:1",
      secret: "s".repeat(32),
      logger: { warn: vi.fn() },
    });

    await expect(updates.start(versionOf("0.9.0"))).resolves.toBe(
      "host-unreachable",
    );
    await expect(updates.read()).rejects.toThrow("fetch failed");
  });
});

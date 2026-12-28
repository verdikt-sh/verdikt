import { once } from "node:events";
import type { Server } from "node:http";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { originOf } from "~/updater/test-utils/origin-of";
import { UpdaterDoor } from "~/updater/updater-door";
import type { UpdaterRefusal } from "~/updater/updater-protocol";

const SECRET = "s".repeat(32);

const start = vi.fn<(version: string) => Promise<UpdaterRefusal | null>>();

let server: Server;

beforeEach(async () => {
  start.mockReset().mockResolvedValue(null);
  server = new UpdaterDoor({
    updater: { run: null, start },
    secret: SECRET,
    logger: { warn: vi.fn() },
  }).server();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
});

afterEach(() => {
  server.close();
});

function call(
  body: string | null,
  {
    path = "/update",
    secret = SECRET,
  }: { path?: string; secret?: string } = {},
): Promise<Response> {
  return fetch(`${originOf(server)}${path}`, {
    headers: { authorization: `Bearer ${secret}` },
    ...(body === null ? {} : { method: "POST", body }),
  });
}

describe("UpdaterDoor", () => {
  it("starts the update the server asks for", async () => {
    const response = await call(JSON.stringify({ version: "0.9.0" }));

    expect(response.status).toBe(202);
    expect(start).toHaveBeenCalledWith("0.9.0");
  });

  it.each(["", "another-secret", `${SECRET}x`])(
    "refuses a caller whose secret is %j",
    async (secret) => {
      const asked = await call(JSON.stringify({ version: "0.9.0" }), {
        secret,
      });
      const read = await call(null, { secret });

      expect([asked.status, read.status]).toEqual([401, 401]);
      expect(start).not.toHaveBeenCalled();
    },
  );

  it.each([
    "not json",
    JSON.stringify({ version: "0.9.0", image: "evil/image" }),
    JSON.stringify({ version: 9 }),
    JSON.stringify({ version: "0.9.0", padding: "x".repeat(2000) }),
  ])("starts nothing on another request", async (body) => {
    const response = await call(body);

    expect(response.status).toBe(409);
    expect(start).not.toHaveBeenCalled();
  });

  it("passes on why an update is refused", async () => {
    start.mockResolvedValue("running");

    const response = await call(JSON.stringify({ version: "0.9.0" }));

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ refusal: "running" });
  });

  it("answers nothing on another path, and its health to anyone", async () => {
    const other = await call(null, { path: "/containers/json" });
    const health = await call(null, { path: "/health", secret: "" });

    expect([other.status, health.status]).toEqual([404, 200]);
  });

  it("answers an error of its own when Docker cannot be reached", async () => {
    start.mockRejectedValue(new Error("no socket"));

    const response = await call(JSON.stringify({ version: "0.9.0" }));

    expect(response.status).toBe(500);
  });
});

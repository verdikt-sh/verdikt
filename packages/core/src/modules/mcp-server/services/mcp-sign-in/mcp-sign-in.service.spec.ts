import { ClockService } from "@repo/core/modules/clock/clock.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { FakeMcpAuthorizationAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-authorization/fake-mcp-authorization.adapter";
import { FakeMcpRedirectAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-redirect/fake-mcp-redirect.adapter";
import {
  MCP_SIGN_INS,
  McpSignInService,
} from "@repo/core/modules/mcp-server/services/mcp-sign-in/mcp-sign-in.service";
import { SecretStoreService } from "@repo/core/modules/secret-store/secret-store.service";
import {
  FakeClockAdapter,
  FakeLoggerAdapter,
  InMemorySecretStoreAdapter,
} from "@repo/core/test-utils/fake-adapters";
import { describe, expect, it, vi } from "vitest";

const SERVER = "https://mcp.linear.example/mcp";

function setUp() {
  const clock = new FakeClockAdapter();
  const redirects = new FakeMcpRedirectAdapter();
  const authorization = new FakeMcpAuthorizationAdapter(() =>
    clock.now().getTime(),
  );
  const store = new InMemorySecretStoreAdapter();
  const signIns = new McpSignInService(
    authorization,
    redirects,
    new SecretStoreService(store),
    new ClockService(clock),
    new LoggingService(new FakeLoggerAdapter()),
  );
  return { clock, redirects, authorization, store, signIns };
}

async function signedIn(world: ReturnType<typeof setUp>): Promise<void> {
  await world.signIns.start(SERVER);
  const [state] = world.redirects.states();
  world.redirects.answer(state ?? "", { code: "code-1", issuer: null });
  await vi.waitFor(async () => {
    expect(await world.signIns.signedIn(SERVER)).toBe(true);
  });
}

describe("McpSignInService", () => {
  it("opens the server's sign-in page once, and keeps its token on the device once the page sends the code back", async () => {
    const world = setUp();

    const first = await world.signIns.start(SERVER);
    const again = await world.signIns.start(SERVER);

    expect(first).toEqual({
      state: "opened",
      url: expect.stringContaining("https://sign-in.example/authorize"),
    });
    expect(again).toEqual(first);
    expect(await world.signIns.bearerOf(SERVER)).toBeNull();
    await signedIn(world);
    expect(await world.signIns.bearerOf(SERVER)).toBe("token-code-1");
    const kept = await world.store.read(MCP_SIGN_INS);
    expect(kept.state).toBe("kept");
  });

  it("answers whether the sign-in it opened went through once the page answers", async () => {
    const world = setUp();
    await world.signIns.start(SERVER);

    const settled = world.signIns.settled(SERVER);
    world.redirects.answer(world.redirects.states()[0] ?? "", {
      code: "code-1",
      issuer: null,
    });

    await expect(settled).resolves.toBe(true);
  });

  it("keeps nothing when the sign-in page never sends a code back", async () => {
    const world = setUp();

    await world.signIns.start(SERVER);
    world.redirects.answer(world.redirects.states()[0] ?? "", null);

    await expect(world.signIns.signedIn(SERVER)).resolves.toBe(false);
    expect((await world.store.read(MCP_SIGN_INS)).state).toBe("absent");
  });

  it("renews an expired token with its refresh token", async () => {
    const world = setUp();
    await signedIn(world);

    world.clock.advance(3600 * 1000);

    expect(await world.signIns.bearerOf(SERVER)).toBe("refresh-code-1-renewed");
  });

  it("renews an expired token once when several requests need it at the same time", async () => {
    const world = setUp();
    await signedIn(world);
    const renew = vi.spyOn(world.authorization, "renew");

    world.clock.advance(3600 * 1000);
    const bearers = await Promise.all([
      world.signIns.bearerOf(SERVER),
      world.signIns.bearerOf(SERVER),
    ]);

    expect(bearers).toEqual([
      "refresh-code-1-renewed",
      "refresh-code-1-renewed",
    ]);
    expect(renew).toHaveBeenCalledOnce();
  });

  it("says a server is not signed in once its token expired and cannot be renewed", async () => {
    const world = setUp();
    await signedIn(world);
    vi.spyOn(world.authorization, "renew").mockResolvedValue(null);

    world.clock.advance(3600 * 1000);

    expect(await world.signIns.signedIn(SERVER)).toBe(false);
  });

  it("keeps the sign-ins already on the device untouched when it cannot read them", async () => {
    const world = setUp();
    const controller = new AbortController();
    await world.store.write(MCP_SIGN_INS, {
      value: "not the sign-ins",
      signal: controller.signal,
    });

    await world.signIns.start(SERVER);
    const [state] = world.redirects.states();
    world.redirects.answer(state ?? "", { code: "code-1", issuer: null });
    await world.signIns.settled(SERVER);

    expect(await world.store.read(MCP_SIGN_INS)).toEqual({
      state: "kept",
      value: "not the sign-ins",
    });
  });

  it("says the sign-in is unavailable when the device cannot keep secrets", async () => {
    const world = setUp();
    vi.spyOn(world.store, "canKeep").mockResolvedValue(false);

    await expect(world.signIns.start(SERVER)).resolves.toEqual({
      state: "unavailable",
    });
  });
});

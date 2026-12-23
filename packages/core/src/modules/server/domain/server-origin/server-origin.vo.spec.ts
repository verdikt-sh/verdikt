import { ServerOriginVO } from "@repo/core/modules/server/domain/server-origin/server-origin.vo";
import { ServerAddressInvalidException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { describe, expect, it } from "vitest";

describe("ServerOriginVO", () => {
  it("keeps the origin and the host of an https address", () => {
    const origin = ServerOriginVO.parse(
      "  https://verdikt.northwind.dev/login?next=1 ",
    );

    expect(origin.origin).toBe("https://verdikt.northwind.dev");
    expect(origin.host).toBe("verdikt.northwind.dev");
  });

  it("reaches an address typed without a scheme over https", () => {
    const origin = ServerOriginVO.parse("verdikt.northwind.dev:8443");

    expect(origin.origin).toBe("https://verdikt.northwind.dev:8443");
    expect(origin.host).toBe("verdikt.northwind.dev:8443");
  });

  it("reads a typed address whose path or query holds another address", () => {
    expect(
      ServerOriginVO.parse("verdikt.northwind.dev/?next=http://elsewhere.dev")
        .origin,
    ).toBe("https://verdikt.northwind.dev");
  });

  it("keeps no user or password typed in the address", () => {
    const origin = ServerOriginVO.parse(
      "https://alex:correct-horse@verdikt.northwind.dev",
    );

    expect(origin.origin).toBe("https://verdikt.northwind.dev");
    expect(origin.host).toBe("verdikt.northwind.dev");
  });

  it.each([
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://[::1]:3000",
  ])("accepts http on this device, at %s", (address) => {
    expect(ServerOriginVO.parse(address).origin).toBe(address);
  });

  it.each([
    ["http away from this device", "http://verdikt.northwind.dev"],
    ["another scheme", "ftp://verdikt.northwind.dev"],
    ["an empty address", "   "],
    ["an address that is not a URL", "https://exa mple.com"],
    ["a scheme that holds a plus", "git+ssh://verdikt.northwind.dev"],
    ["a host that only looks local", "http://localhost.northwind.dev"],
  ])("refuses %s", (_name, address) => {
    expect(() => ServerOriginVO.parse(address)).toThrow(
      ServerAddressInvalidException,
    );
  });
});

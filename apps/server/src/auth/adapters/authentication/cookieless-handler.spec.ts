import { describe, expect, it } from "vitest";

import { CookielessHandler } from "./cookieless-handler";

describe("CookielessHandler", () => {
  it("hides the request's cookies from the handler it wraps, and keeps its other headers and its body", async () => {
    const seen: Request[] = [];
    const handler = new CookielessHandler((request) => {
      seen.push(request);
      return Promise.resolve(new Response(null, { status: 204 }));
    });

    await handler.handle(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          cookie: "better-auth.session_token=stolen.signature",
          "content-type": "application/json",
          "x-verdikt-device-name": "Mac",
        },
        body: JSON.stringify({ email: "marie.dubois@example.com" }),
      }),
    );

    expect(seen).toHaveLength(1);
    expect(seen[0]?.headers.has("cookie")).toBe(false);
    expect(seen[0]?.headers.get("x-verdikt-device-name")).toBe("Mac");
    await expect(seen[0]?.json()).resolves.toEqual({
      email: "marie.dubois@example.com",
    });
  });

  it("lets no cookie and no session header the wrapped handler sets leave, and keeps the status, the other headers and the body", async () => {
    const handler = new CookielessHandler(() => {
      const headers = new Headers({
        "content-type": "application/json",
        "set-auth-token": "token.signature",
        "access-control-expose-headers": "set-auth-token",
      });
      headers.append("set-cookie", "better-auth.session_token=token.signature");
      headers.append("set-cookie", "better-auth.session_data=cache");
      return Promise.resolve(
        new Response(JSON.stringify({ token: "token" }), {
          status: 201,
          headers,
        }),
      );
    });

    const response = await handler.handle(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
      }),
    );

    expect(response.status).toBe(201);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(response.headers.has("set-auth-token")).toBe(false);
    expect(response.headers.has("access-control-expose-headers")).toBe(false);
    expect(response.headers.get("content-type")).toBe("application/json");
    await expect(response.json()).resolves.toEqual({ token: "token" });
  });

  it("keeps the other headers the wrapped handler exposes to a page, without the session header", async () => {
    const handler = new CookielessHandler(() =>
      Promise.resolve(
        new Response(null, {
          status: 204,
          headers: {
            "set-auth-token": "token.signature",
            "access-control-expose-headers":
              "X-Retry-After, Set-Auth-Token ,x-request-id",
          },
        }),
      ),
    );

    const response = await handler.handle(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
      }),
    );

    expect(response.headers.has("set-auth-token")).toBe(false);
    expect(response.headers.get("access-control-expose-headers")).toBe(
      "X-Retry-After, x-request-id",
    );
  });
});

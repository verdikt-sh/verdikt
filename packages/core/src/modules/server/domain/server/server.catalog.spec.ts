import { SESSION_JSON } from "@repo/core/modules/server/domain/server/server.catalog";
import { describe, expect, it } from "vitest";

const VERSION_1 = {
  origin: "https://verdikt.northwind.dev",
  host: "verdikt.northwind.dev",
  token: "kept-token",
  organisation: "Northwind",
  email: "alex@northwind.dev",
  role: "member",
};

describe("SESSION_JSON", () => {
  it("reads a session kept in version 2 without the organisation id and the member id", () => {
    const kept = JSON.stringify({
      v: 2,
      value: { ...VERSION_1, incompatibility: null },
    });

    expect(SESSION_JSON.parse(kept)).toEqual({
      ...VERSION_1,
      incompatibility: null,
      organisationId: null,
      pluginRepository: null,
      memberId: null,
    });
  });

  it("reads a session kept in version 3 without the organisation plugin repository", () => {
    const kept = JSON.stringify({
      v: 3,
      value: {
        ...VERSION_1,
        incompatibility: null,
        organisationId: "0193f5a0-7c1e-7a00-8000-000000000001",
        memberId: "0193f5a0-7c1e-7a00-8000-000000000002",
      },
    });

    expect(SESSION_JSON.parse(kept)).toMatchObject({
      organisationId: "0193f5a0-7c1e-7a00-8000-000000000001",
      pluginRepository: null,
    });
  });

  it("reads a session kept in version 1 the same way", () => {
    expect(
      SESSION_JSON.parse(JSON.stringify({ v: 1, value: VERSION_1 })),
    ).toEqual({
      ...VERSION_1,
      incompatibility: null,
      organisationId: null,
      pluginRepository: null,
      memberId: null,
    });
  });

  it("keeps both ids and the organisation plugin repository", () => {
    const session = {
      ...VERSION_1,
      role: "member" as const,
      incompatibility: null,
      organisationId: "0193f5a0-7c1e-7a00-8000-000000000001",
      pluginRepository: "northwind/agent-skills",
      memberId: "0193f5a0-7c1e-7a00-8000-000000000002",
    };

    expect(SESSION_JSON.parse(SESSION_JSON.stringify(session))).toEqual(
      session,
    );
  });
});

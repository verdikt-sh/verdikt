import { SESSION_JSON } from "@repo/core/modules/server/domain/server/server.catalog";
import { describe, expect, it } from "vitest";

const NORTHWIND_ID = "0193f5a0-7c1e-7a00-8000-000000000001";
const MEMBER_ID = "0193f5a0-7c1e-7a00-8000-000000000002";

const VERSION_1 = {
  origin: "https://verdikt.northwind.dev",
  host: "verdikt.northwind.dev",
  token: "kept-token",
  organisation: "Northwind",
  email: "alex@northwind.dev",
  role: "member",
};

const VERSION_4 = {
  ...VERSION_1,
  role: "member" as const,
  incompatibility: null,
  organisationId: NORTHWIND_ID,
  pluginRepository: "northwind/agent-skills",
  memberId: MEMBER_ID,
};

describe("SESSION_JSON", () => {
  it("reads a session kept in version 4 as the one session of its organisation", () => {
    expect(
      SESSION_JSON.parse(JSON.stringify({ v: 4, value: VERSION_4 })),
    ).toEqual({ [NORTHWIND_ID]: VERSION_4 });
  });

  it("reads a session kept in version 3 without the organisation plugin repository", () => {
    const kept = JSON.stringify({
      v: 3,
      value: {
        ...VERSION_1,
        incompatibility: null,
        organisationId: NORTHWIND_ID,
        memberId: MEMBER_ID,
      },
    });

    expect(SESSION_JSON.parse(kept)).toEqual({
      [NORTHWIND_ID]: { ...VERSION_4, pluginRepository: null },
    });
  });

  it("drops a session kept before the server named its organisation, which no organisation can hold", () => {
    expect(
      SESSION_JSON.parse(JSON.stringify({ v: 1, value: VERSION_1 })),
    ).toEqual({});
    expect(
      SESSION_JSON.parse(
        JSON.stringify({
          v: 2,
          value: { ...VERSION_1, incompatibility: null },
        }),
      ),
    ).toEqual({});
  });

  it("keeps the session of each organisation, with both ids and the organisation plugin repository", () => {
    const contosoId = "0193f5a0-7c1e-7a00-8000-000000000003";
    const sessions = {
      [NORTHWIND_ID]: VERSION_4,
      [contosoId]: {
        ...VERSION_4,
        origin: "https://verdikt.contoso.dev",
        organisationId: contosoId,
      },
    };

    expect(SESSION_JSON.parse(SESSION_JSON.stringify(sessions))).toEqual(
      sessions,
    );
  });
});

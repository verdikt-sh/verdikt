import {
  SESSION_JSON,
  sameIdentity,
} from "@repo/core/modules/server/domain/server/server.catalog";
import { DEFAULT_DOCUMENT_SETTINGS } from "@repo/server-contract/document-path";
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
  memberId: MEMBER_ID,
};

const WITH_PLUGIN = {
  ...VERSION_4,
  pluginRepository: "northwind/agent-skills",
};

const VERSION_7 = { ...VERSION_4, documents: DEFAULT_DOCUMENT_SETTINGS };

describe("SESSION_JSON", () => {
  it("reads a session kept in version 4 as the one session of its organisation, its document settings not yet known", () => {
    expect(
      SESSION_JSON.parse(JSON.stringify({ v: 4, value: WITH_PLUGIN })),
    ).toEqual({ [NORTHWIND_ID]: { ...VERSION_4, documents: null } });
  });

  it("reads the sessions kept in version 5 with their document settings not yet known", () => {
    expect(
      SESSION_JSON.parse(
        JSON.stringify({ v: 5, value: { [NORTHWIND_ID]: WITH_PLUGIN } }),
      ),
    ).toEqual({ [NORTHWIND_ID]: { ...VERSION_4, documents: null } });
  });

  it("reads a session kept in version 3 with its document settings not yet known", () => {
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
      [NORTHWIND_ID]: { ...VERSION_4, documents: null },
    });
  });

  it("reads the sessions kept in version 6 without the plugin repository an older server published", () => {
    expect(
      SESSION_JSON.parse(
        JSON.stringify({
          v: 6,
          value: {
            [NORTHWIND_ID]: {
              ...WITH_PLUGIN,
              documents: DEFAULT_DOCUMENT_SETTINGS,
            },
          },
        }),
      ),
    ).toEqual({ [NORTHWIND_ID]: VERSION_7 });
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

  it("keeps the session of each organisation, with both ids and its document settings", () => {
    const contosoId = "0193f5a0-7c1e-7a00-8000-000000000003";
    const sessions = {
      [NORTHWIND_ID]: VERSION_7,
      [contosoId]: {
        ...VERSION_7,
        documents: null,
        origin: "https://verdikt.contoso.dev",
        organisationId: contosoId,
      },
    };

    expect(SESSION_JSON.parse(SESSION_JSON.stringify(sessions))).toEqual(
      sessions,
    );
  });
});

describe("SESSION_JSON, on what a session may hold", () => {
  it.each([
    { role: "owner" as const },
    { role: "admin" as const },
    {
      incompatibility: {
        outdated: "app" as const,
        version: "0.1.0",
        neededVersion: "0.4.0",
      },
    },
    {
      incompatibility: {
        outdated: "server" as const,
        version: "0.0.9",
        neededVersion: "0.1.0",
      },
    },
    { documents: { keptKinds: [], maxBytes: 0 } },
  ])("keeps and reads back a session with %j", (change) => {
    const sessions = { [NORTHWIND_ID]: { ...VERSION_7, ...change } };

    expect(SESSION_JSON.parse(SESSION_JSON.stringify(sessions))).toEqual(
      sessions,
    );
  });
});

describe("sameIdentity", () => {
  it("holds two identities the same when their document settings say the same", () => {
    expect(
      sameIdentity(VERSION_7, {
        ...VERSION_7,
        documents: {
          keptKinds: [...DEFAULT_DOCUMENT_SETTINGS.keptKinds],
          maxBytes: DEFAULT_DOCUMENT_SETTINGS.maxBytes,
        },
      }),
    ).toBe(true);
  });

  it("tells two identities apart when their document settings differ", () => {
    expect(
      sameIdentity(VERSION_7, {
        ...VERSION_7,
        documents: { keptKinds: ["markdown"], maxBytes: 1024 },
      }),
    ).toBe(false);
    expect(sameIdentity(VERSION_7, { ...VERSION_7, documents: null })).toBe(
      false,
    );
  });

  it("holds two identities whose document settings are not known the same", () => {
    const unknown = { ...VERSION_7, documents: null };

    expect(sameIdentity(unknown, { ...unknown })).toBe(true);
  });

  it.each([
    { organisation: "Northwind Traders" },
    { organisationId: "0193f5a0-7c1e-7a00-8000-000000000009" },
    { memberId: "0193f5a0-7c1e-7a00-8000-000000000009" },
    { email: "alex@contoso.dev" },
    { role: "admin" as const },
  ])("tells two identities apart when they differ by %j", (change) => {
    expect(sameIdentity(VERSION_7, { ...VERSION_7, ...change })).toBe(false);
  });
});

import type { CreateResetLinkResponseDto } from "@repo/core/modules/server/commands/create-reset-link/create-reset-link.response.dto";
import type { ResetMemberPasswordResponseDto } from "@repo/core/modules/server/commands/reset-member-password/reset-member-password.response.dto";
import type { GetAccessLinkResponseDto } from "@repo/core/modules/server/queries/get-access-link/get-access-link.response.dto";
import type { GetServerResponseDto } from "@repo/core/modules/server/queries/get-server/get-server.response.dto";
import type { ListDevicesResponseDto } from "@repo/core/modules/server/queries/list-devices/list-devices.response.dto";
import type { ListMembersResponseDto } from "@repo/core/modules/server/queries/list-members/list-members.response.dto";
import {
  toDeviceList,
  toDevicesSignedOut,
  toIssuedAccessLink,
  toMemberList,
  toOpenedAccessLink,
  toPendingAccessLink,
  toServer,
} from "@repo/host/rpc/mappers/server.mapper";
import type {
  DeviceList,
  DevicesSignedOut,
  IssuedAccessLink,
  MemberList,
  PendingAccessLink,
  Server,
} from "@repo/sdk";
import { expect, expectTypeOf, it } from "vitest";

it("describes the connection the same way in core and in the contract", () => {
  expectTypeOf<Server>().toEqualTypeOf<GetServerResponseDto>();
});

it("says when the app is solo", () => {
  expect(toServer({ connections: [], shown: null })).toEqual({
    connections: [],
    shown: null,
  });
});

it("passes each organisation, its server and its account through", () => {
  const connection = {
    orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
    organisation: { name: "Northwind" },
    server: {
      origin: "https://verdikt.northwind.dev",
      host: "verdikt.northwind.dev",
    },
    account: {
      email: "alex@northwind.dev",
      role: "member" as const,
      name: "Alex Martin",
    },
    link: "unreachable" as const,
    incompatibility: null,
    copiesConversations: true,
    deletesConversations: false,
    membersReadInsights: false,
  };

  expect(
    toServer({ connections: [connection], shown: connection.orgId }),
  ).toEqual({ connections: [connection], shown: connection.orgId });
});

it.each([
  { outdated: "app" as const, version: "0.1.0", neededVersion: "0.4.0" },
  { outdated: "server" as const, version: "0.2.3", neededVersion: "0.3.0" },
])("passes the $outdated being too old through", (incompatibility) => {
  const connection = {
    orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
    organisation: { name: "Northwind" },
    server: {
      origin: "https://verdikt.northwind.dev",
      host: "verdikt.northwind.dev",
    },
    account: {
      email: "alex@northwind.dev",
      role: "member" as const,
      name: "Alex Martin",
    },
    link: "reachable" as const,
    incompatibility,
    copiesConversations: null,
    deletesConversations: null,
    membersReadInsights: null,
  };

  expect(
    toServer({ connections: [connection], shown: connection.orgId }),
  ).toEqual({ connections: [connection], shown: connection.orgId });
});

it("passes each device through", () => {
  const device = {
    id: "mac-mini",
    name: "Mac mini (office)",
    appVersion: "0.1.0",
    signedInAt: "2026-10-14T09:00:00.000Z",
    lastActiveAt: "2026-11-11T09:00:00.000Z",
    current: false,
  };

  expect(toDeviceList({ devices: [device] })).toEqual({ devices: [device] });
});

it("describes the devices the same way in core and in the contract", () => {
  expectTypeOf<DeviceList>().toEqualTypeOf<ListDevicesResponseDto>();
});

it("passes a device the server knows no name or version of through", () => {
  const device = {
    id: "unnamed",
    name: null,
    appVersion: null,
    signedInAt: "2026-10-14T09:00:00.000Z",
    lastActiveAt: "2026-11-11T09:00:00.000Z",
    current: false,
  };

  expect(toDeviceList({ devices: [device] })).toEqual({ devices: [device] });
});

it("says no access link waits", () => {
  expect(toPendingAccessLink({ link: null, suggestedName: null })).toEqual({
    link: null,
    suggestedName: null,
  });
});

it("passes an access link through, with its organisation and its server's host and origin", () => {
  const link: GetAccessLinkResponseDto["link"] = {
    kind: "invitation",
    state: "valid",
    organisation: "Northwind",
    host: "verdikt.northwind.dev",
    origin: "https://verdikt.northwind.dev",
    invitedBy: "Léa Moreau",
    email: null,
    copiesConversations: true,
    sendRules: [{ kind: "side", rule: "never" }],
  };

  expect(toPendingAccessLink({ link, suggestedName: "Sam Rivera" })).toEqual({
    suggestedName: "Sam Rivera",
    link: {
      kind: "invitation",
      state: "valid",
      organisation: { name: "Northwind" },
      server: {
        host: "verdikt.northwind.dev",
        origin: "https://verdikt.northwind.dev",
      },
      invitedBy: "Léa Moreau",
      email: null,
      copiesConversations: true,
      sendRules: [{ kind: "side", rule: "never" }],
    },
  });
});

it("gives the kind and the server's host of the access link just opened", () => {
  expect(
    toOpenedAccessLink({ kind: "reset", host: "verdikt.northwind.dev" }),
  ).toEqual({ kind: "reset", server: { host: "verdikt.northwind.dev" } });
});

it("passes an access link the app knows no organisation of through", () => {
  expect(
    toPendingAccessLink({
      link: {
        kind: "reset",
        state: "unknown",
        organisation: null,
        host: "elsewhere",
        origin: null,
        invitedBy: null,
        email: null,
        copiesConversations: true,
        sendRules: null,
      },
      suggestedName: null,
    }),
  ).toMatchObject({
    link: { organisation: null, server: { host: "elsewhere" } },
  });
});

it("knows the same access link states and kinds in core and in the contract", () => {
  type CoreLink = NonNullable<GetAccessLinkResponseDto["link"]>;
  type ContractLink = NonNullable<PendingAccessLink["link"]>;
  expectTypeOf<ContractLink["kind"]>().toEqualTypeOf<CoreLink["kind"]>();
  expectTypeOf<ContractLink["state"]>().toEqualTypeOf<CoreLink["state"]>();
});

it("describes the members, the devices signed out and an issued link the same way in core and in the contract", () => {
  expectTypeOf<MemberList>().toEqualTypeOf<ListMembersResponseDto>();
  expectTypeOf<DevicesSignedOut>().toEqualTypeOf<ResetMemberPasswordResponseDto>();
  expectTypeOf<IssuedAccessLink>().toEqualTypeOf<CreateResetLinkResponseDto>();
});

it("passes the members, the devices signed out and an issued link through", () => {
  const members = [
    {
      id: "thomas",
      name: "Thomas Petit",
      email: "thomas@northwind.dev",
      role: "member" as const,
      deviceCount: 2,
      you: false,
    },
  ];
  const link = { id: "l1", url: "https://verdikt.northwind.dev/invite/k7" };

  expect(toMemberList({ members })).toEqual({ members });
  expect(toDevicesSignedOut({ devicesSignedOut: 2 })).toEqual({
    devicesSignedOut: 2,
  });
  expect(toIssuedAccessLink(link)).toEqual(link);
});

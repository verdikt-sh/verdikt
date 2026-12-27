import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { Role } from "@repo/server-contract/access";
import { describe, expect, it, vi } from "vitest";

import type { AccountRepository } from "~/accounts/database/account.repository";
import type { MemberRepository } from "~/accounts/database/member.repository";
import { MemberEntity } from "~/accounts/domain/member/member.entity";
import { MembersService } from "~/accounts/members.service";
import { PasswordRemoval } from "~/auth/password-removal";

const NOW = new Date("2026-11-14T10:00:00.000Z");

interface MemberLike {
  role?: Role;
  name?: string;
  joined?: number;
}

function memberOf(
  id: string,
  { role = "member", name = id, joined = 0 }: MemberLike = {},
): MemberEntity {
  const at = new Date(NOW.getTime() + joined);
  return new MemberEntity({
    id,
    props: { name, email: `${id}@example.com`, role },
    createdAt: at,
    updatedAt: at,
  });
}

function membersOf(
  members: readonly MemberEntity[],
  { goneMeanwhile = false }: { goneMeanwhile?: boolean } = {},
) {
  const signedOut = goneMeanwhile ? null : 2;
  const accounts = {
    listMembers: vi.fn(() =>
      Promise.resolve(members.map((member) => ({ member, deviceCount: 1 }))),
    ),
    removeMember: vi.fn(() => Promise.resolve(signedOut)),
    resetPassword: vi.fn(() => Promise.resolve(signedOut)),
  };
  const rows = {
    find: (id: string) =>
      Promise.resolve(members.find((member) => member.id === id) ?? null),
    rename: vi.fn(({ memberId, name }: { memberId: string; name: string }) =>
      Promise.resolve(goneMeanwhile ? null : memberOf(memberId, { name })),
    ),
  };
  const service = new MembersService(
    accounts as unknown as AccountRepository,
    new ClockService({
      now: () => NOW,
      timeZone: () => "UTC",
      timer: () => ({ cancel: () => undefined }),
    }),
    rows as unknown as MemberRepository,
  );
  return { service, accounts, rows };
}

const TEAM = [
  memberOf("owner", { role: "owner" }),
  memberOf("admin", { role: "admin" }),
  memberOf("other-admin", { role: "admin" }),
  memberOf("member"),
];

const REFUSED = [
  { actorId: "admin", memberId: "owner", code: "MEMBER.PROTECTED" },
  { actorId: "owner", memberId: "owner", code: "MEMBER.PROTECTED" },
  { actorId: "admin", memberId: "admin", code: "MEMBER.PROTECTED" },
  { actorId: "admin", memberId: "stranger", code: "MEMBER.NOT_FOUND" },
] as const;

const ALLOWED = [
  ["owner", "admin"],
  ["owner", "member"],
  ["admin", "other-admin"],
  ["admin", "member"],
] as const;

describe.each(["remove", "resetPassword"] as const)(
  "MembersService.%s",
  (action) => {
    it.each(REFUSED)(
      "refuses $actorId on $memberId with $code, and writes nothing",
      async ({ actorId, memberId, code }) => {
        const { service, accounts } = membersOf(TEAM);

        await expect(
          service[action]({ actorId, memberId }),
        ).rejects.toMatchObject({ code });

        expect(accounts.removeMember).not.toHaveBeenCalled();
        expect(accounts.resetPassword).not.toHaveBeenCalled();
      },
    );

    it.each(ALLOWED)(
      "lets the %s act on the %s, and tells how many devices it signed out",
      async (actorId, memberId) => {
        const { service } = membersOf(TEAM);

        await expect(service[action]({ actorId, memberId })).resolves.toBe(2);
      },
    );

    it("says a member someone else removed meanwhile is not found", async () => {
      const { service } = membersOf(TEAM, { goneMeanwhile: true });

      await expect(
        service[action]({ actorId: "admin", memberId: "member" }),
      ).rejects.toMatchObject({ code: "MEMBER.NOT_FOUND" });
    });
  },
);

describe("MembersService", () => {
  it("removes, or resets the password of, the member it is told, now", async () => {
    const { service, accounts } = membersOf(TEAM);
    const action = { actorId: "admin", memberId: "member" };

    await service.remove(action);
    await service.resetPassword(action);

    expect(accounts.removeMember).toHaveBeenCalledExactlyOnceWith({
      memberId: "member",
      at: NOW,
    });
    expect(accounts.resetPassword).toHaveBeenCalledExactlyOnceWith({
      memberId: "member",
      at: NOW,
      removal: new PasswordRemoval(NOW),
    });
  });

  it("lists the owner, the admins, then the members, each by arrival, then by id", async () => {
    const { service } = membersOf([
      memberOf("m-late", { joined: 9 }),
      memberOf("m-b", { joined: 1 }),
      memberOf("a-late", { role: "admin", joined: 5 }),
      memberOf("m-a", { joined: 1 }),
      memberOf("m-c", { joined: 1 }),
      memberOf("a-early", { role: "admin", joined: 2 }),
      memberOf("owner", { role: "owner", joined: 99 }),
    ]);

    const listed = await service.list();

    expect(listed.map(({ member }) => member.id)).toEqual([
      "owner",
      "a-early",
      "a-late",
      "m-a",
      "m-b",
      "m-c",
      "m-late",
    ]);
  });

  it("finds a member, or nobody", async () => {
    const { service } = membersOf(TEAM);

    await expect(service.find("admin")).resolves.toBe(TEAM[1]);
    await expect(service.find("stranger")).resolves.toBeNull();
  });

  it("gives the directory by name, then by id", async () => {
    const { service } = membersOf([
      memberOf("2", { name: "Zoé" }),
      memberOf("4", { name: "Ana" }),
      memberOf("1", { name: "Mia" }),
      memberOf("3", { name: "Ana" }),
      memberOf("5", { name: "Ana" }),
    ]);

    const directory = await service.directory();

    expect(directory.map(({ id }) => id)).toEqual(["3", "4", "5", "1", "2"]);
  });

  it("renames a member under the name typed, trimmed, and writes nothing for the same name", async () => {
    const { service, rows } = membersOf([memberOf("lea", { name: "Léa" })]);

    await expect(
      service.rename({ memberId: "lea", name: " Léa " }),
    ).resolves.toMatchObject({ changed: false });
    expect(rows.rename).not.toHaveBeenCalled();

    const renamed = await service.rename({ memberId: "lea", name: " Lena " });
    expect(renamed.changed).toBe(true);
    expect(renamed.member.name).toBe("Lena");
    expect(rows.rename).toHaveBeenCalledExactlyOnceWith({
      memberId: "lea",
      name: "Lena",
      at: NOW,
    });
  });

  it("renames nobody when the member is gone, before or meanwhile", async () => {
    const gone = { code: "MEMBER.NOT_FOUND" };

    await expect(
      membersOf([]).service.rename({ memberId: "lea", name: "Lena" }),
    ).rejects.toMatchObject(gone);
    await expect(
      membersOf([memberOf("lea")], { goneMeanwhile: true }).service.rename({
        memberId: "lea",
        name: "Lena",
      }),
    ).rejects.toMatchObject(gone);
  });
});

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { TestingModule } from "@nestjs/testing";
import { FakeServerApiAdapter } from "@repo/core/modules/server/adapters/server-api/fake-server-api.adapter";
import {
  FAKE_ORGANISATION_ID,
  memberIdOf,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import { MemberDirectoryChangedEvent } from "@repo/core/modules/server/domain/member-directory/member-directory-changed.event";
import { MemberDirectoryService } from "@repo/core/modules/server/services/member-directory/member-directory.service";
import { MemberService } from "@repo/core/modules/server/services/member/member.service";
import {
  type BootedServer,
  bootServerService,
  CONNECT_INPUT,
  SERVER_SCRIPT,
} from "@repo/core/test-utils/server-service-testing";
import { StubCipher } from "@repo/core/test-utils/server-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORG = FAKE_ORGANISATION_ID;

function member(
  id: string,
  name: string,
): NonNullable<FakeServerScriptInput["members"]> {
  return [
    { id, name, email: `${id}@northwind.dev`, role: "member", deviceCount: 1 },
  ];
}

const ADA = member("ada", "Ada");
const ALAN = member("alan", "Alan");

function numbering(booted: BootedServer): (next: number) => Promise<unknown> {
  const pull = booted.server.pullChanges.bind(booted.server);
  let current = 0;
  vi.spyOn(booted.server, "pullChanges").mockImplementation(
    async (session, window) => {
      const answer = await pull(session, window);
      return answer.ok
        ? { ok: true, value: { ...answer.value, directory: current } }
        : answer;
    },
  );
  return (next) => {
    current = next;
    return booted.service.pullChanges({
      orgId: ORG,
      window: { after: 0, limit: 10 },
    });
  };
}

describe("MemberDirectoryService, through ServerService", () => {
  let directory: string;
  let scriptFile: string;
  let cipher: StubCipher;
  const modules: TestingModule[] = [];

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-directory-"));
    scriptFile = join(directory, "test-server.json");
    cipher = new StubCipher();
    await script({ members: [...ADA, ...ALAN] });
  });

  afterEach(async () => {
    await Promise.all(modules.splice(0).map((module) => module.close()));
    await rm(directory, { recursive: true, force: true });
  });

  async function script(
    changes: Partial<FakeServerScriptInput>,
  ): Promise<void> {
    await writeFile(
      scriptFile,
      JSON.stringify({ ...SERVER_SCRIPT, ...changes }),
    );
  }

  async function boot(): Promise<BootedServer> {
    const booted = await bootServerService({ directory, scriptFile, cipher });
    modules.push(booted.module);
    return booted;
  }

  async function connected(): Promise<BootedServer> {
    const booted = await boot();
    const asked = vi.spyOn(booted.server, "listMemberDirectory");
    await booted.service.connect(CONNECT_INPUT);
    await vi.waitFor(() => {
      expect(asked).toHaveBeenCalledTimes(1);
    });
    await vi.waitFor(async () => {
      await expect(booted.service.members(ORG)).resolves.toHaveLength(2);
    });
    asked.mockClear();
    return booted;
  }

  it("keeps the email of the member who signed in, and finds it again without a session", async () => {
    const alex = memberIdOf(CONNECT_INPUT.email);
    await script({
      members: [
        ...ADA,
        {
          id: alex,
          name: "Alex Martin",
          email: CONNECT_INPUT.email,
          role: "member",
          deviceCount: 1,
        },
      ],
    });
    const { module, service } = await connected();
    await service.disconnect(ORG);

    const directories = module.get(MemberDirectoryService);

    await expect(directories.memberOf(ORG, alex)).resolves.toEqual({
      name: "Alex Martin",
      email: CONNECT_INPUT.email,
    });
    await expect(directories.memberOf(ORG, "ada")).resolves.toEqual({
      name: "Ada",
      email: null,
    });
    await expect(directories.memberOf(ORG, "nobody")).resolves.toBeNull();
  });

  it("knows no member in solo, and asks the server nothing", async () => {
    const { service, server } = await boot();
    const asked = vi.spyOn(server, "listMemberDirectory");

    await expect(service.memberNames(ORG)).resolves.toEqual(new Map());
    await expect(service.members(ORG)).resolves.toEqual([]);
    await service.learnMembers({ orgId: ORG, owners: new Set(["ada"]) });

    expect(asked).not.toHaveBeenCalled();
  });

  it("keeps the directory the server gave at the first connection of the launch, and asks for it only once", async () => {
    const { service, server } = await connected();
    const asked = vi.spyOn(server, "listMemberDirectory");

    await service.check(ORG);
    await service.check(ORG);

    await expect(service.members(ORG)).resolves.toEqual([
      { id: "ada", name: "Ada" },
      { id: "alan", name: "Alan" },
    ]);
    await expect(service.memberNames(ORG)).resolves.toEqual(
      new Map([
        ["ada", "Ada"],
        ["alan", "Alan"],
      ]),
    );
    expect(asked).not.toHaveBeenCalled();
  });

  it("asks the server again for an owner it does not know, once per owner and per launch", async () => {
    const { service, server } = await connected();
    const asked = vi.spyOn(server, "listMemberDirectory");
    await script({ members: [...ADA, ...ALAN, ...member("grace", "Grace")] });

    await service.learnMembers({
      orgId: ORG,
      owners: new Set(["ada", "alan"]),
    });
    expect(asked).not.toHaveBeenCalled();

    await service.learnMembers({
      orgId: ORG,
      owners: new Set(["ada", "grace", "ghost"]),
    });
    await service.learnMembers({ orgId: ORG, owners: new Set(["ghost"]) });
    await service.learnMembers({
      orgId: ORG,
      owners: new Set(["grace", "ghost"]),
    });

    expect(asked).toHaveBeenCalledTimes(1);
    await expect(service.memberNames(ORG)).resolves.toEqual(
      new Map([
        ["ada", "Ada"],
        ["alan", "Alan"],
        ["grace", "Grace"],
      ]),
    );
  });

  it("keeps the name of a member the server no longer lists, out of the members", async () => {
    const { service } = await connected();
    await script({ members: ALAN });

    await service.learnMembers({ orgId: ORG, owners: new Set(["ghost"]) });

    await expect(service.members(ORG)).resolves.toEqual([
      { id: "alan", name: "Alan" },
    ]);
    await expect(service.memberNames(ORG)).resolves.toEqual(
      new Map([
        ["alan", "Alan"],
        ["ada", "Ada"],
      ]),
    );
  });

  it("does not throw when the server cannot be reached, and keeps what it knew", async () => {
    const { service, server } = await connected();
    const asked = vi
      .spyOn(server, "listMemberDirectory")
      .mockResolvedValue({ ok: false, failure: "unreachable" });

    await expect(
      service.learnMembers({ orgId: ORG, owners: new Set(["ghost"]) }),
    ).resolves.toBeUndefined();

    expect(asked).toHaveBeenCalledTimes(1);
    await expect(service.members(ORG)).resolves.toHaveLength(2);
  });

  it("asks again for an owner it could not learn while the server was unreachable", async () => {
    const { service, server } = await connected();
    const asked = vi
      .spyOn(server, "listMemberDirectory")
      .mockResolvedValueOnce({ ok: false, failure: "unreachable" });
    await script({ members: [...ADA, ...ALAN, ...member("grace", "Grace")] });

    await service.learnMembers({ orgId: ORG, owners: new Set(["grace"]) });
    await service.learnMembers({ orgId: ORG, owners: new Set(["grace"]) });

    expect(asked).toHaveBeenCalledTimes(2);
    await expect(service.memberNames(ORG)).resolves.toEqual(
      new Map([
        ["ada", "Ada"],
        ["alan", "Alan"],
        ["grace", "Grace"],
      ]),
    );
  });

  it("asks again at the next change of the link when the first refresh of the launch got no answer", async () => {
    const booted = await boot();
    const asked = vi
      .spyOn(booted.server, "listMemberDirectory")
      .mockResolvedValueOnce({ ok: false, failure: "unreachable" });
    await booted.service.connect(CONNECT_INPUT);
    await vi.waitFor(() => {
      expect(asked).toHaveBeenCalledTimes(1);
    });
    await expect(booted.service.members(ORG)).resolves.toEqual([]);

    await script({ members: [...ADA, ...ALAN], answers: "unreachable" });
    await booted.service.check(ORG);
    await script({ members: [...ADA, ...ALAN] });
    await booted.service.check(ORG);

    await vi.waitFor(async () => {
      await expect(booted.service.members(ORG)).resolves.toHaveLength(2);
    });
  });

  it("announces a refresh that changed the directory, and only that one", async () => {
    const { service, events } = await connected();
    const heard: string[] = [];
    events.subscribe((event) => {
      if (event instanceof MemberDirectoryChangedEvent) {
        heard.push(event.orgId);
      }
    });

    await service.learnMembers({ orgId: ORG, owners: new Set(["ghost"]) });
    expect(heard).toEqual([]);

    await script({ members: [...ADA, ...ALAN, ...member("grace", "Grace")] });
    await service.learnMembers({ orgId: ORG, owners: new Set(["grace"]) });

    expect(heard).toHaveLength(1);
  });

  it("reads the directory again when a pull brings a new number for it, but not at the first number of a launch that read it already, nor at the same number", async () => {
    const booted = await connected();
    const asked = vi.spyOn(booted.server, "listMemberDirectory");
    await script({ members: [...member("ada", "Ada Lovelace"), ...ALAN] });
    const pulledWith = numbering(booted);

    await pulledWith(4);
    await pulledWith(4);
    expect(asked).not.toHaveBeenCalled();

    await pulledWith(5);
    expect(asked).toHaveBeenCalledTimes(1);
    await expect(booted.service.memberNames(ORG)).resolves.toEqual(
      new Map([
        ["ada", "Ada Lovelace"],
        ["alan", "Alan"],
      ]),
    );
  });

  it("renames its member on the server, and reads the directory again at once", async () => {
    await script({ members: [...ADA, ...member("alex", "Alex")] });
    const { module, service } = await connected();

    await module.get(MemberService).rename({ orgId: ORG, name: "Alex Martin" });

    await expect(service.memberNames(ORG)).resolves.toEqual(
      new Map([
        ["ada", "Ada"],
        ["alex", "Alex Martin"],
      ]),
    );
  });

  describe("while a read of the directory that began before the change is still running", () => {
    const ALEX = member("alex", "Alex");

    async function readingAnOldDirectory(
      joined: NonNullable<FakeServerScriptInput["members"]> = [],
    ): Promise<{
      booted: BootedServer;
      answer: () => void;
    }> {
      await script({ members: [...ADA, ...ALEX] });
      const booted = await connected();
      await script({ members: [...ADA, ...ALEX, ...joined] });
      const { server } = booted;
      const read = FakeServerApiAdapter.prototype.listMemberDirectory;
      const answered = Promise.withResolvers<void>();
      const asked = vi
        .spyOn(booted.server, "listMemberDirectory")
        .mockImplementationOnce(async (key) => {
          const old = await read.call(server, key);
          await answered.promise;
          return old;
        });
      void booted.service.learnMembers({
        orgId: ORG,
        owners: new Set(["ghost"]),
      });
      await vi.waitFor(() => {
        expect(asked).toHaveBeenCalledTimes(1);
      });
      return {
        booted,
        answer: () => {
          setTimeout(answered.resolve, 20);
        },
      };
    }

    it("shows the new name of a member who renames themself", async () => {
      const { booted, answer } = await readingAnOldDirectory();

      const renaming = booted.module
        .get(MemberService)
        .rename({ orgId: ORG, name: "Alex Martin" });
      answer();
      await renaming;

      const names = await booted.service.memberNames(ORG);
      expect(names.get("alex")).toBe("Alex Martin");
    });

    it("learns an owner who joined since", async () => {
      const { booted, answer } = await readingAnOldDirectory();
      await script({ members: [...ADA, ...ALEX, ...member("grace", "Grace")] });

      const learning = booted.service.learnMembers({
        orgId: ORG,
        owners: new Set(["grace"]),
      });
      answer();
      await learning;

      const names = await booted.service.memberNames(ORG);
      expect(names.get("grace")).toBe("Grace");
    });

    it("asks nothing more for an owner that read already names", async () => {
      const { booted, answer } = await readingAnOldDirectory(
        member("grace", "Grace"),
      );

      const learning = booted.service.learnMembers({
        orgId: ORG,
        owners: new Set(["grace"]),
      });
      answer();
      await learning;

      expect(booted.server.listMemberDirectory).toHaveBeenCalledTimes(1);
      const names = await booted.service.memberNames(ORG);
      expect(names.get("grace")).toBe("Grace");
    });

    it("does not wait for that read when it knows every owner", async () => {
      const { booted, answer } = await readingAnOldDirectory();

      await expect(
        booted.service.learnMembers({ orgId: ORG, owners: new Set(["ada"]) }),
      ).resolves.toBeUndefined();

      answer();
    });

    it("reads it again for a new number", async () => {
      const { booted, answer } = await readingAnOldDirectory();
      const pulledWith = numbering(booted);
      await pulledWith(4);
      await script({ members: [...member("ada", "Ada Lovelace"), ...ALEX] });

      const pulling = pulledWith(5);
      answer();
      await pulling;

      const names = await booted.service.memberNames(ORG);
      expect(names.get("ada")).toBe("Ada Lovelace");
    });
  });
});

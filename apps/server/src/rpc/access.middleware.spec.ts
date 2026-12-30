import { call, implement } from "@orpc/server";
import {
  type Access,
  type Role,
  serverProcedure,
} from "@repo/server-contract/access";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { AccessPolicy } from "~/access/access.policy";
import type { Viewer } from "~/access/viewer";
import { RolePermissions } from "~/auth/role-permissions";
import { accessMiddleware } from "~/rpc/access.middleware";
import { Admission } from "~/rpc/admission";
import type { ServerContext } from "~/rpc/server.context";

function viewerOf(role: Role): Viewer {
  return {
    memberId: `the-${role}`,
    sessionId: "device-1",
    role,
    permissions: new RolePermissions().of(role),
  };
}

function noteOf(access: Access) {
  const seen = vi.fn();
  const contract = serverProcedure
    .meta({ access })
    .input(z.object({ note: z.string() }))
    .output(z.string());
  const procedure = implement({ read: contract })
    .$context<ServerContext>()
    .use(accessMiddleware)
    .read.handler(({ context, input }) => {
      seen(context.viewer);
      return input.note;
    });
  return { procedure, seen };
}

function contextOf(resolveViewer: () => Promise<Viewer | null>): ServerContext {
  return {
    access: new AccessPolicy(),
    admission: new Admission(),
    migrations: { isMigrated: () => true },
    viewers: { resolveViewer },
    headers: new Headers(),
  } as unknown as ServerContext;
}

const INVITERS = { permission: "member:invite" } as const;

describe("accessMiddleware", () => {
  it.each([
    ["member", "member"],
    ["admin", INVITERS],
    ["owner", INVITERS],
  ] as const)(
    "hands the %s it lets in to the procedure",
    async (role, access) => {
      const { procedure, seen } = noteOf(access);
      const viewer = viewerOf(role);

      await expect(
        call(
          procedure,
          { note: "hello" },
          { context: contextOf(() => Promise.resolve(viewer)) },
        ),
      ).resolves.toBe("hello");

      expect(seen).toHaveBeenCalledExactlyOnceWith(viewer);
    },
  );

  it("forbids a member a permission they lack, before the procedure or its input is read", async () => {
    const { procedure, seen } = noteOf(INVITERS);

    await expect(
      call(procedure, { note: 1 } as never, {
        context: contextOf(() => Promise.resolve(viewerOf("member"))),
      }),
    ).rejects.toMatchObject({ code: "AUTH.FORBIDDEN", status: 403 });

    expect(seen).not.toHaveBeenCalled();
  });

  it("refuses a member removed between two calls, as a caller who is not signed in", async () => {
    const { procedure, seen } = noteOf("member");
    const resolveViewer = vi
      .fn<() => Promise<Viewer | null>>()
      .mockResolvedValueOnce(viewerOf("member"))
      .mockResolvedValueOnce(null);
    const request = () => ({ context: contextOf(resolveViewer) });

    await call(procedure, { note: "before" }, request());
    await expect(
      call(procedure, { note: "after" }, request()),
    ).rejects.toMatchObject({ code: "AUTH.UNAUTHORIZED", status: 401 });

    expect(seen).toHaveBeenCalledOnce();
  });

  it("decides again for a second procedure of one request, on the session it read once", async () => {
    const member = noteOf("member");
    const owners = noteOf({ permission: "member:list" });
    const resolveViewer = vi.fn(() => Promise.resolve(viewerOf("member")));
    const request = { context: contextOf(resolveViewer) };

    await call(member.procedure, { note: "mine" }, request);
    await expect(
      call(owners.procedure, { note: "all" }, request),
    ).rejects.toMatchObject({ code: "AUTH.FORBIDDEN", status: 403 });

    expect(member.seen).toHaveBeenCalledOnce();
    expect(owners.seen).not.toHaveBeenCalled();
    expect(resolveViewer).toHaveBeenCalledOnce();
  });

  it("neither lets in nor signs out a caller whose session cannot be read", async () => {
    const { procedure, seen } = noteOf("member");

    await expect(
      call(
        procedure,
        { note: "hello" },
        { context: contextOf(() => Promise.reject(new Error("no database"))) },
      ),
    ).rejects.toThrow("no database");

    expect(seen).not.toHaveBeenCalled();
  });

  it("reads no session for a public procedure, and hands it no member", async () => {
    const { procedure, seen } = noteOf("public");
    const resolveViewer = vi.fn(() => Promise.resolve(viewerOf("owner")));

    await call(
      procedure,
      { note: "hello" },
      { context: contextOf(resolveViewer) },
    );

    expect(resolveViewer).not.toHaveBeenCalled();
    expect(seen).toHaveBeenCalledExactlyOnceWith(null);
  });
});

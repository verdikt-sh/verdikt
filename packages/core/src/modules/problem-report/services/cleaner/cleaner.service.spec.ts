import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import { CoreProblemReportModule } from "@repo/core/modules/problem-report/problem-report.module";
import { CleanerService } from "@repo/core/modules/problem-report/services/cleaner/cleaner.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  type ServerConnection,
  ServerService,
} from "@repo/core/modules/server/server.service";
import { CoreSystemModule } from "@repo/core/modules/system/system.module";
import { SystemService } from "@repo/core/modules/system/system.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootTaskCreation,
  createTaskInRepo,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class FolderGoneException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.PROCESS_CWD_INVALID;
}

const CONNECTION: ServerConnection = {
  orgId: "org-1",
  session: {
    origin: "https://verdikt.example.com",
    token: "token",
    email: "zoe@example.com",
    organisation: "Contoso",
    host: "verdikt.example.com",
    organisationId: "org-1",
    memberId: "member-1",
    role: "member",
    pluginRepository: null,
    documents: null,
  },
  link: "unreachable",
  incompatibility: null,
};

describe("CleanerService", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootTaskCreation({
      imports: [CoreSystemModule, CoreProblemReportModule],
    });
    await createTaskInRepo(bed, {
      taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
      prompt: "Import the payroll",
      root: "/Users/alex/code/platform",
      originUrl: "git@github.com:northwind/platform.git",
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  function open() {
    return bed.module.get(CleanerService).open();
  }

  function openForWords() {
    return bed.module.get(CleanerService).openForWords();
  }

  function connect() {
    const server = bed.module.get(ServerService);
    vi.spyOn(server, "connections").mockResolvedValue([CONNECTION]);
    return server;
  }

  async function connectedCleaner() {
    const server = connect();
    vi.spyOn(server, "memberNames").mockResolvedValue(
      new Map([["member-2", "Zoe Lane"]]),
    );
    vi.spyOn(bed.module.get(SystemService), "owner").mockResolvedValue({
      home: "/Users/alexm",
      user: "alexm",
      deviceName: "buildbox.corp.example.com",
      osName: "macOS 15.1",
    });
    return open();
  }

  it("hides the owner, under every name of the account and of the device", async () => {
    vi.spyOn(bed.module.get(SystemService), "owner").mockResolvedValue({
      home: "/Users/alex",
      user: "alex",
      deviceName: "buildbox.corp.example.com",
      osName: "macOS 15.1",
    });
    const cleaner = await open();

    expect(
      cleaner.clean(
        "alex or Alex Martin on buildbox, buildbox.local, MacBook Pro",
      ),
    ).toBe("[user] or [user] on [device], [device], [device]");
  });

  it("hides what the board holds, and tells once each value it hid", async () => {
    const cleaner = await open();

    expect(cleaner.clean("Import the payroll of northwind/platform")).toBe(
      "[title] of [remote]",
    );
    cleaner.cleanGenerated("northwind/platform, see src/cart.ts");
    expect(cleaner.hidden).toEqual([
      { kind: "title", value: "Import the payroll" },
      { kind: "remote", value: "northwind/platform" },
      { kind: "path", value: "src/cart.ts" },
    ]);
  });

  it("hides the members this device knows, the server out of reach", async () => {
    vi.spyOn(connect(), "memberNames").mockResolvedValue(
      new Map([["member-2", "Zoe Lane"]]),
    );

    expect((await open()).clean("Zoe Lane of Contoso")).toBe(
      "[member] of [organisation]",
    );
  });

  it("refuses, and says so in the log, when it knows no member of a connected organisation", async () => {
    connect();

    await expect(open()).rejects.toThrow("the members to hide");
    expect(bed.logger.messages("error")).toContain(
      "the members to hide could not be told",
    );
  });

  it("refuses while the keychain cannot read the sessions, whose organisations it cannot name", async () => {
    vi.spyOn(
      bed.module.get(ServerService),
      "hasUnreadableSession",
    ).mockResolvedValue(true);

    await expect(open()).rejects.toThrow("the sessions to hide");
    expect((await openForWords()).complete).toBe(false);
  });

  it("refuses while it cannot read one session beside another, and still hides from the words what the other names", async () => {
    const server = connect();
    vi.spyOn(server, "hasUnreadableSession").mockResolvedValue(true);
    vi.spyOn(server, "memberNames").mockResolvedValue(
      new Map([["member-2", "Zoe Lane"]]),
    );

    await expect(open()).rejects.toThrow("the sessions to hide");
    const words = await openForWords();

    expect(words.complete).toBe(false);
    expect(words.cleaner.clean("Zoe Lane of Contoso")).toBe(
      "[member] of [organisation]",
    );
  });

  it("hides the host of a server on a port of its own, written with the port or without", async () => {
    const server = bed.module.get(ServerService);
    vi.spyOn(server, "connections").mockResolvedValue([
      {
        ...CONNECTION,
        session: {
          ...CONNECTION.session,
          origin: "https://verdikt.example.com:8443",
          host: "verdikt.example.com:8443",
        },
      },
    ]);
    vi.spyOn(server, "memberNames").mockResolvedValue(
      new Map([["member-2", "Zoe Lane"]]),
    );

    expect(
      (await open()).clean(
        "https://verdikt.example.com:8443/a, ping verdikt.example.com",
      ),
    ).toBe("https://[organisation]/a, ping [organisation]");
  });

  it("hides the branch of a worktree and the name of its folder", async () => {
    vi.spyOn(bed.module.get(WorktreeService), "forTasks").mockResolvedValue(
      new Map([
        [
          "0190a3c2-7b1e-7c00-8000-000000000001",
          {
            kind: "worktree",
            status: "ready",
            path: "/srv/worktrees/fabrikam-invoices",
            branch: "alex/fabrikam-merger",
            failure: null,
          },
        ],
      ]),
    );

    expect(
      (await open()).clean("alex/fabrikam-merger in fabrikam-invoices"),
    ).toBe("[branch] in [branch]");
  });

  it("refuses when the members cannot be read", async () => {
    vi.spyOn(connect(), "memberNames").mockRejectedValue(new Error("no disk"));

    await expect(open()).rejects.toThrow("no disk");
  });

  it("refuses, and says so in the log, when a remote cannot be read", async () => {
    vi.spyOn(bed.module.get(RepoService), "remotesOf").mockRejectedValue(
      new Error("no git"),
    );

    await expect(open()).rejects.toThrow("no git");
    expect(bed.logger.messages("warn")).toContain(
      "the remotes of a repository could not be read",
    );
  });

  it("hides the remote a task remembers when the folder of its repository is gone", async () => {
    vi.spyOn(bed.module.get(RepoService), "remotesOf").mockRejectedValue(
      new FolderGoneException("gone"),
    );

    expect((await open()).clean("in northwind/platform and platform")).toBe(
      "in [remote] and [repo]",
    );
  });

  it("cleans the words with every value it could gather, and says some are missing", async () => {
    const server = connect();
    vi.spyOn(server, "memberNames").mockRejectedValue(new Error("no disk"));
    vi.spyOn(bed.module.get(RepoService), "remotesOf").mockRejectedValue(
      new Error("no git"),
    );
    vi.spyOn(bed.module.get(SystemService), "owner").mockRejectedValue(
      new Error("no owner"),
    );

    const { cleaner, complete } = await openForWords();

    expect(complete).toBe(false);
    expect(
      cleaner.clean(
        "Alex Martin, platform, Import the payroll, Contoso, zoe@example.com, /opt/plan",
      ),
    ).toBe("[user], [repo], [title], [organisation], [email], [path]");
    expect(bed.logger.messages("warn")).toContain(
      "a source of the values to hide could not be read",
    );
  });

  it("says nothing is missing when every value was gathered", async () => {
    expect((await openForWords()).complete).toBe(true);
  });

  describe("whatever the shape of what is private", () => {
    const AROUND: readonly ((text: string) => string)[] = [
      (text) => `at ${text} now`,
      (text) => `at "${text}" now`,
      (text) => `see \`${text}\`, twice`,
      (text) => `(${text})`,
      (text) => `[${text}]`,
      (text) => `<${text}>`,
      (text) => `**${text}**`,
      (text) => `Error:${text}`,
      (text) => `cwd=${text}`,
      (text) => `a|${text}|b`,
      (text) => `a\n${text}\nb`,
      (text) => `a -> ${text};`,
      (text) => JSON.stringify({ at: text }),
    ];

    const around = fc.constantFrom(...AROUND);
    const casing = fc.constantFrom(
      (text: string) => text,
      (text: string) => text.toUpperCase(),
      (text: string) => text.toLowerCase(),
    );
    const written = fc.constantFrom(
      (text: string) => text,
      (text: string) => encodeURIComponent(text),
      (text: string) => encodeURI(text),
      (text: string) => encodeURIComponent(text).replaceAll("%20", "+"),
      (text: string) => `https://example.org/a?q=${encodeURIComponent(text)}&b`,
      (text: string) => `-tmp-${text.replaceAll(/[^a-z\d]/giu, "-")}-x`,
      (text: string) => `my_${text}.log`,
    );

    it("hides every value the device knows", async () => {
      const cleaner = await connectedCleaner();
      const known = fc.constantFrom(
        "/Users/alexm",
        "alexm",
        "buildbox.corp.example.com",
        "buildbox",
        "northwind/platform",
        "northwind",
        "platform",
        "Import the payroll",
        "Zoe Lane",
        "Contoso",
        "verdikt.example.com",
        "zoe@example.com",
      );

      await fc.assert(
        fc.property(
          fc.record({ known, casing, written, around }),
          fc.constantFrom("clean" as const, "cleanGenerated" as const),
          (shape, how) => {
            const text = shape.around(shape.written(shape.casing(shape.known)));
            expect(cleaner[how](text)).not.toMatch(
              /alexm|buildbox|northwind|platform|payroll|zoe|lane|contoso|verdikt\.example/iu,
            );
          },
        ),
        { numRuns: 500, seed: 20_261_222 },
      );
    });

    it("hides the paths, the e-mail addresses and the secrets it never saw", async () => {
      const cleaner = await connectedCleaner();
      const secret = fc
        .stringMatching(/^[A-Za-z0-9]{36}$/u)
        .map((random) => `Marker${random}`);
      const shape = fc.constantFrom(
        ...["/srv/Marker", "/home/bob/Marker", "~/Marker", "$HOME/Marker"].map(
          (path) => () => path,
        ),
        ...["file:///srv/Marker/a.txt", "/srv/a/Marker.txt:12:3"].map(
          (path) => () => path,
        ),
        ...["marker@acme.example", "a.marker+b@mail.acme.example"].map(
          (email) => () => email,
        ),
        ...["bob@marker.example", "mailto:marker@acme.example"].map(
          (email) => () => email,
        ),
        ...["git@marker.example:acme/app.git", "root@marker"].map(
          (address) => () => address,
        ),
        ...["ghp_", "gho_", "github_pat_", "sk-ant-api03-", "xoxb-"].map(
          (prefix) => (text: string) => `${prefix}${text}`,
        ),
        ...["glpat-", "sk_live_", "npm_", "Bearer ", "token="].map(
          (prefix) => (text: string) => `${prefix}${text}`,
        ),
        ...["password: ", "--token ", "AWS_SECRET_ACCESS_KEY="].map(
          (prefix) => (text: string) => `${prefix}${text}`,
        ),
        (text: string) => `https://bob:${text}@example.org/a`,
        (text: string) => `https://${text}@example.org/a`,
        (text: string) => `https://example.org/a?access_token=${text}&b=1`,
        (text: string) => `verdikt://join?server=example.org&token=${text}`,
      );

      await fc.assert(
        fc.property(
          fc.record({ shape, secret, around }),
          fc.constantFrom("clean" as const, "cleanGenerated" as const),
          (parts, how) => {
            const text = parts.around(parts.shape(parts.secret));
            expect(cleaner[how](text)).not.toMatch(/marker/iu);
          },
        ),
        { numRuns: 500, seed: 20_261_222 },
      );
    });

    it("changes nothing of a text it already cleaned", async () => {
      const cleaner = await connectedCleaner();
      const piece = fc.constantFrom(
        "alexm",
        "Contoso",
        "Zoe Lane",
        "northwind/platform",
        "Import",
        "/srv/a/b.txt",
        "zoe@example.com",
        "token=abcdef1234567890",
        "payroll",
        "src/cart.ts",
        "the",
        "repo",
        "[",
        "]",
        "'",
        "\n",
      );

      await fc.assert(
        fc.property(
          fc.array(piece, { maxLength: 8 }),
          fc.constantFrom("clean" as const, "cleanGenerated" as const),
          (pieces, how) => {
            const once = cleaner[how](pieces.join(" "));
            expect(cleaner[how](once)).toBe(once);
          },
        ),
        { numRuns: 500, seed: 20_261_222 },
      );
    });
  });
});

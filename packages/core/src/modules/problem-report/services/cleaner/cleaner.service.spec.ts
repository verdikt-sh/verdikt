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
import {
  bootTaskCreation,
  createTaskInRepo,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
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
});

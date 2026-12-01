import {
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FakeLauncherAdapter } from "@repo/core/modules/open-in/adapters/launcher/fake-launcher.adapter";
import type { LauncherPort } from "@repo/core/modules/open-in/adapters/launcher/launcher.port";
import { ProcessLauncherAdapter } from "@repo/core/modules/open-in/adapters/launcher/process-launcher.adapter";
import type {
  LaunchOutcome,
  LaunchPlan,
} from "@repo/core/modules/open-in/domain/open-in/open-in.types";
import { OpenInLaunchDomainService } from "@repo/core/modules/open-in/domain/services/open-in-launch/open-in-launch.domain-service";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SETTLE_MS = 3000;
const SHORT_SETTLE_MS = 200;

type Created = { launcher: LauncherPort; close: () => Promise<void> };

function shell(text: string, cwd: string): LaunchPlan {
  return { itemId: "c1", program: "shell", args: [text], cwd, env: {} };
}

function open(args: string[]): LaunchPlan {
  return { itemId: "zed", program: "open", args, cwd: "/", env: {} };
}

interface Case {
  name: string;
  plan: (cwd: string) => LaunchPlan;
  outcome: LaunchOutcome;
}

const CASES: Case[] = [
  {
    name: "answers exited 0 for a command that succeeds",
    plan: (cwd) => shell("true && exit 0", cwd),
    outcome: { state: "exited", code: 0 },
  },
  {
    name: "answers the code of a command that fails",
    plan: (cwd) => shell("exit 3", cwd),
    outcome: { state: "exited", code: 3 },
  },
  {
    name: "answers 127 for a command the shell cannot find",
    plan: (cwd) => shell("verdikt-no-such-program --flag", cwd),
    outcome: { state: "exited", code: 127 },
  },
  {
    name: "answers exited 0 for an open that succeeds",
    plan: () => open(["/"]),
    outcome: { state: "exited", code: 0 },
  },
];

async function real({
  openBin = "/usr/bin/true",
  settleMs = SETTLE_MS,
}: { openBin?: string; settleMs?: number } = {}): Promise<Created> {
  const bed = await bootRealProcessService();
  return {
    launcher: new ProcessLauncherAdapter(
      bed.service,
      { loginShell: () => "/bin/sh" },
      { openBin, settleMs },
    ),
    close: bed.close,
  };
}

function fake(cwd: string): Promise<Created> {
  const launcher = new FakeLauncherAdapter();
  for (const { plan, outcome } of CASES) {
    launcher.answer(plan(cwd), outcome);
  }
  launcher.answer(shell("/bin/sleep 1", cwd), { state: "running" });
  launcher.answer(open(["/missing"]), { state: "exited", code: 1 });
  launcher.answer(open(["/missing-open"]), { state: "missing" });
  return Promise.resolve({ launcher, close: () => Promise.resolve() });
}

describe.each([
  {
    name: "ProcessLauncherAdapter",
    create: () => real(),
    createShort: () => real({ settleMs: SHORT_SETTLE_MS }),
    createFailingOpen: () => real({ openBin: "/usr/bin/false" }),
    createMissingOpen: () => real({ openBin: "/verdikt/no-such/open" }),
  },
  {
    name: "FakeLauncherAdapter",
    create: (cwd: string) => fake(cwd),
    createShort: (cwd: string) => fake(cwd),
    createFailingOpen: (cwd: string) => fake(cwd),
    createMissingOpen: (cwd: string) => fake(cwd),
  },
])(
  "$name keeps the launcher port's contract",
  ({ create, createShort, createFailingOpen, createMissingOpen }) => {
    const opened: Created[] = [];
    let cwd: string;

    async function launcherOf(made: Promise<Created>): Promise<LauncherPort> {
      const created = await made;
      opened.push(created);
      return created.launcher;
    }

    beforeEach(async () => {
      cwd = await realpath(await mkdtemp(join(tmpdir(), "verdikt-launch-")));
    });

    afterEach(async () => {
      await Promise.all(opened.splice(0).map((created) => created.close()));
      await rm(cwd, { recursive: true, force: true });
    });

    it.each(CASES)("$name", async ({ plan, outcome }) => {
      const launcher = await launcherOf(create(cwd));

      await expect(launcher.launch(plan(cwd))).resolves.toEqual(outcome);
    });

    it("answers running for a program still there after the wait", async () => {
      const launcher = await launcherOf(createShort(cwd));

      await expect(
        launcher.launch(shell("/bin/sleep 1", cwd)),
      ).resolves.toEqual({
        state: "running",
      });
    });

    it("answers the code of an open that fails", async () => {
      const launcher = await launcherOf(createFailingOpen(cwd));

      await expect(launcher.launch(open(["/missing"]))).resolves.toEqual({
        state: "exited",
        code: 1,
      });
    });

    it("answers missing when the program cannot start", async () => {
      const launcher = await launcherOf(createMissingOpen(cwd));

      await expect(launcher.launch(open(["/missing-open"]))).resolves.toEqual({
        state: "missing",
      });
    });
  },
);

describe("ProcessLauncherAdapter in a real shell", () => {
  let cwd: string;
  let created: Created;

  beforeEach(async () => {
    cwd = await realpath(await mkdtemp(join(tmpdir(), "verdikt-launch-")));
    created = await real();
  });

  afterEach(async () => {
    await created.close();
    await rm(cwd, { recursive: true, force: true });
  });

  it("runs both sides of &&, and hands a hostile path over as one argument that runs nothing", async () => {
    await writeFile(
      join(cwd, "args.sh"),
      'printf "%s\\n" "$#" "$@" > received.txt\n',
    );
    const path = join(cwd, "a b", "$(touch PWNED)", "'x\";y");
    const plan = new OpenInLaunchDomainService().plan({
      target: {
        id: "c1",
        kind: "command",
        name: "args",
        command: "/bin/sh ./args.sh --folder={path} && touch done",
      },
      path,
      worktree: cwd,
    });

    await expect(created.launcher.launch(plan)).resolves.toEqual({
      state: "exited",
      code: 0,
    });

    expect(await readFile(join(cwd, "received.txt"), "utf8")).toBe(
      `1\n--folder=${path}\n`,
    );
    expect((await readdir(cwd)).toSorted()).toEqual([
      "args.sh",
      "done",
      "received.txt",
    ]);
  });
});

import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createGitRepo, git } from "./git-repo.js";
import type { RealServer } from "./real-server.js";
import { commitAll, type ScriptRepo } from "./script-tasks.js";
import { OWNER } from "./sync-screen.js";

const REMOTES = "git.example.invalid/acme";

export type CopiedAutomation = {
  id: string;
  name: string;
  flow: string;
  repo: string;
  cron: string;
  secrets: readonly string[];
  takeOvers: number;
};

export type OtherComputer = {
  save: (automation: CopiedAutomation) => Promise<void>;
};

export function copiedAutomation(
  fields: Omit<CopiedAutomation, "id" | "secrets" | "takeOvers">,
  secrets: readonly string[] = [],
): CopiedAutomation {
  return { id: randomUUID(), secrets, takeOvers: 0, ...fields };
}

export async function otherComputerOf(
  server: RealServer,
): Promise<OtherComputer> {
  const deviceId = randomUUID();
  const token = await server.signIn(OWNER);
  const createdAt = new Date().toISOString();
  let sent = 0;
  return {
    save: async ({ id, name, flow, repo, cron, secrets, takeOvers }) => {
      sent += 1;
      await server.pushAs(token, deviceId, [
        {
          id: sent,
          name: "automation.save",
          args: {
            id,
            createdAt,
            updatedAt: new Date().toISOString(),
            deletedAt: null,
            name,
            flowLevel: "project",
            flowName: flow,
            repoName: repo,
            repoRemote: `${REMOTES}/${repo}`,
            launchText: null,
            inputs: {},
            secretInputs: secrets,
            cron,
            enabled: true,
            deviceId,
            takeOvers,
          },
        },
      ]);
    },
  };
}

export function clonedRepo(
  name: string,
  flows: Readonly<Record<string, string>>,
): ScriptRepo {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "verdikt-e2e-")));
  const root = createGitRepo(join(top, name));
  git(root, "remote", "add", "origin", `https://${REMOTES}/${name}.git`);
  const folder = join(root, ".verdikt", "flows");
  mkdirSync(folder, { recursive: true });
  for (const [flow, text] of Object.entries(flows)) {
    writeFileSync(join(folder, `${flow}.yaml`), text);
  }
  commitAll(root, "add the flows");
  return {
    root,
    remove: () => {
      rmSync(top, { recursive: true, force: true });
    },
  };
}

import type { AppRequest } from "@repo/host/host-protocol";
import type { AppLink, UpdateBlock } from "@repo/sdk/electron-bridge";
import { beforeEach, describe, expect, it } from "vitest";

import { AppRequestDesk } from "./app-request-desk.js";
import type { UpdatePrepared } from "./update-broker.js";

const LINK: AppLink = {
  kind: "place",
  taskId: "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d",
  path: null,
  orgId: null,
  memberTask: false,
};

describe("AppRequestDesk", () => {
  let done: string[];
  let block: UpdateBlock | null;
  let prepared: UpdatePrepared;

  beforeEach(() => {
    done = [];
    block = null;
    prepared = "done";
  });

  async function serve(request: AppRequest): Promise<string[]> {
    const note = (what: string) => () => {
      done.push(what);
    };
    const desk = new AppRequestDesk({
      logger: { error: note("log") },
      updates: {
        blockedBy: () => Promise.resolve(block),
        prepareInstall: (version) => {
          done.push(`prepare ${version}`);
          return Promise.resolve(prepared);
        },
      },
      quits: { agree: note("agree") },
      move: () => {
        done.push("move");
        return Promise.resolve();
      },
      reveal: note("reveal"),
      offer: ({ kind }) => {
        done.push(`offer ${kind}`);
      },
      quit: note("quit"),
    });
    await desk.serve(request, (answer) => {
      done.push(`answer ${answer}`);
    });
    return done;
  }

  it("brings the window forward, on the place it is given", async () => {
    await expect(serve({ kind: "show", link: null })).resolves.toEqual([
      "reveal",
      "answer done",
    ]);
    done = [];
    await expect(serve({ kind: "show", link: LINK })).resolves.toEqual([
      "offer place",
      "reveal",
      "answer done",
    ]);
  });

  it("answers before it quits, and asks the window nothing more", async () => {
    await expect(serve({ kind: "quit" })).resolves.toEqual([
      "answer done",
      "agree",
      "quit",
    ]);
  });

  it("moves only an app that is not where it belongs", async () => {
    await expect(serve({ kind: "move" })).resolves.toEqual([
      "answer not-needed",
    ]);
    done = [];
    block = "outside-applications";
    await expect(serve({ kind: "move" })).resolves.toEqual([
      "answer done",
      "agree",
      "move",
    ]);
  });

  it("restarts on a version once it is ready, and never without", async () => {
    const request = { kind: "install-update", version: "0.8.0" } as const;
    await expect(serve(request)).resolves.toEqual([
      "prepare 0.8.0",
      "answer done",
      "agree",
      "quit",
    ]);
    done = [];
    prepared = "notice-only";
    await expect(serve(request)).resolves.toEqual([
      "prepare 0.8.0",
      "answer notice-only",
    ]);
  });
});

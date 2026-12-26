import { FileCodeCorner, FileText, Link2Off } from "lucide-react";
import { describe, expect, it } from "vitest";

import { linkGroup } from "~/features/command-menu/lib/link-source";
import type {
  MenuEffects,
  MenuItem,
} from "~/features/command-menu/lib/sources";
import type { DocLinkTarget } from "~/lib/doc-link";

const LINK = {
  server: "https://verdikt.northwind.dev",
  taskId: "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d",
  path: ".verdikt/tasks/speed-up/plan.md",
};

function onlyRow(target: DocLinkTarget): MenuItem {
  const group = linkGroup(LINK, target);
  expect(group).toMatchObject({ key: "link", heading: "Verdikt link" });
  expect(group.items).toHaveLength(1);
  const [row] = group.items;
  if (row === undefined) {
    throw new Error("no row");
  }
  return row;
}

function effects(): MenuEffects & { went: unknown[] } {
  const went: unknown[] = [];
  return {
    went,
    go: (destination) => {
      went.push(destination);
      return Promise.resolve("navigated");
    },
    runRowAction: () => ({ kind: "refused" }),
    fireShortcut: () => Promise.resolve("stayed"),
    switchTo: () => Promise.resolve("stayed"),
    opener: null,
  };
}

describe("linkGroup", () => {
  it("shows a member's document by its name, its owner and its task", () => {
    const row = onlyRow({
      kind: "found",
      owner: { name: "Alan" },
      taskTitle: "Speed up the board",
    });

    expect(row).toMatchObject({
      icon: FileText,
      name: { text: "plan.md", marks: [] },
      context: { text: "Alan · Speed up the board", marks: [] },
      end: { kind: "action", text: "Open document" },
      disabled: false,
    });
  });

  it("shows a document of mine by its task alone, html with its own icon", () => {
    const group = linkGroup(
      { ...LINK, path: "report.html" },
      { kind: "found", owner: null, taskTitle: "Fix the login" },
    );

    expect(group.items[0]).toMatchObject({
      icon: FileCodeCorner,
      name: { text: "report.html" },
      context: { text: "Fix the login" },
    });
  });

  it("opens a member's document on the Board's task view", async () => {
    const row = onlyRow({
      kind: "found",
      owner: { name: "Alan" },
      taskTitle: "Speed up the board",
    });
    const menu = effects();

    await expect(row.run(menu)).resolves.toBe("navigated");

    expect(menu.went).toEqual([
      expect.objectContaining({
        to: "/board/tasks/$taskId",
        params: { taskId: LINK.taskId },
      }),
    ]);
  });

  it("opens a document of mine on its task view", async () => {
    const row = onlyRow({
      kind: "found",
      owner: null,
      taskTitle: "Fix the login",
    });
    const menu = effects();

    expect(row).toMatchObject({
      icon: FileText,
      name: { text: "plan.md", marks: [] },
      context: { text: "Fix the login", marks: [] },
      end: { kind: "action", text: "Open document" },
      disabled: false,
    });
    await expect(row.run(menu)).resolves.toBe("navigated");
    expect(menu.went).toEqual([
      expect.objectContaining({
        to: "/tasks/$taskId",
        params: { taskId: LINK.taskId },
      }),
    ]);
  });

  it.each<{ when: string; target: DocLinkTarget; name: string; why: string }>([
    {
      when: "in solo",
      target: { kind: "solo" },
      name: "Verdikt is in solo mode",
      why: "Connect to an organization to open links",
    },
    {
      when: "while paused",
      target: { kind: "paused" },
      name: "Links are paused until the versions match",
      why: "See the banner: sharing needs the server",
    },
    {
      when: "to no document",
      target: { kind: "not-found" },
      name: "No document at this link",
      why: "It may have been deleted, or its task archived",
    },
    {
      when: "that could not be read",
      target: "unreadable",
      name: "Could not read this link",
      why: "Verdikt could not look for its document. Paste it again to retry.",
    },
  ])("says why a link $when does not open", async ({ target, name, why }) => {
    const row = onlyRow(target);
    const menu = effects();

    expect(row).toMatchObject({
      icon: Link2Off,
      name: { text: name, marks: [] },
      context: { text: why, marks: [] },
      end: null,
      disabled: true,
    });
    await expect(row.run(menu)).resolves.toBe("stayed");
    expect(menu.went).toEqual([]);
  });

  it("shows no row while the link is being looked up", () => {
    expect(linkGroup(LINK, "pending").items).toEqual([]);
  });
});

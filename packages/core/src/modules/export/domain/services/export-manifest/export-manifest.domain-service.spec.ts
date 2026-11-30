import type { ExportThreadSource } from "@repo/core/modules/export/domain/export/export.types";
import { ExportManifestDomainService } from "@repo/core/modules/export/domain/services/export-manifest/export-manifest.domain-service";
import { ExportNameDomainService } from "@repo/core/modules/export/domain/services/export-name/export-name.domain-service";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-11-13T09:30:00.000Z");
const LATER = new Date("2026-11-14T10:00:00.000Z");

const TASK = {
  title: "Rate limit the login",
  repoName: "platform",
  branch: "ada/rate-limit-the-login",
  state: "on",
  archivedAt: null,
  createdAt: AT,
  updatedAt: LATER,
};

function taskFolderNameOf(path: string): string | null {
  return path.startsWith(".verdikt/tasks/")
    ? (path.split("/").at(-1) ?? null)
    : null;
}

function comment(body: string, deleted = false) {
  return {
    author: { name: "Ada Lovelace" },
    body,
    createdAt: AT,
    editedAt: null,
    deleted,
  };
}

function thread(
  path: string,
  comments: ExportThreadSource["comments"],
): ExportThreadSource {
  return {
    path,
    anchor: { exact: "the plan" },
    createdAt: AT,
    resolvedAt: null,
    comments,
  };
}

describe("ExportManifestDomainService", () => {
  const manifests = new ExportManifestDomainService(
    new ExportNameDomainService(),
  );

  describe("folders", () => {
    it("names each export folder with a readable slug of its title", () => {
      expect(
        manifests
          .folders([
            { title: "Rate limit the login!" },
            { title: "Écrire le café" },
          ])
          .map(({ folder }) => folder),
      ).toEqual(["rate-limit-the-login", "ecrire-le-cafe"]);
    });

    it("adds -2, -3 to titles that give the same slug and names an empty one task", () => {
      expect(
        manifests
          .folders([
            { title: "Fix it" },
            { title: "fix IT" },
            { title: "Fix it?" },
            { title: "日本語" },
            { title: "" },
          ])
          .map(({ folder }) => folder),
      ).toEqual(["fix-it", "fix-it-2", "fix-it-3", "task", "task-2"]);
    });

    it("cuts a long title without leaving a dash at the end", () => {
      const [entry] = manifests.folders([
        { title: `${"a".repeat(59)} tail of the title` },
      ]);

      expect(entry?.folder).toBe("a".repeat(59));
    });
  });

  describe("files", () => {
    it("lays the task folder documents flat and keeps the path of an added one", () => {
      expect([
        ...manifests.files(
          [
            ".verdikt/tasks/rate-limit/task.md",
            ".verdikt/tasks/rate-limit/plan.md",
            "docs/notes.md",
            ".verdikt/tasks/rate-limit/plan.md",
          ],
          taskFolderNameOf,
        ),
      ]).toEqual([
        [".verdikt/tasks/rate-limit/task.md", "task.md"],
        [".verdikt/tasks/rate-limit/plan.md", "plan.md"],
        ["docs/notes.md", "docs/notes.md"],
      ]);
    });

    it("gives a second document of the same name a free one", () => {
      expect([
        ...manifests.files(
          [".verdikt/tasks/a/plan.md", "Plan.md", "README"],
          taskFolderNameOf,
        ),
      ]).toEqual([
        [".verdikt/tasks/a/plan.md", "plan.md"],
        ["Plan.md", "Plan-2.md"],
        ["README", "README"],
      ]);
    });
  });

  describe("manifest", () => {
    it("writes version 1 with the tasks, their documents and the comments they show, without ids or absolute paths", () => {
      const files = manifests.files(
        [".verdikt/tasks/rate-limit/plan.md"],
        taskFolderNameOf,
      );

      const manifest = manifests.manifest({
        exportedAt: LATER,
        tasks: [
          {
            folder: "rate-limit-the-login",
            task: { ...TASK, archivedAt: LATER, state: "off" },
            files,
            documents: [{ file: "plan.md", size: 12, sha256: "abc" }],
            threads: [
              thread(".verdikt/tasks/rate-limit/plan.md", [
                comment("Looks good"),
                comment("Gone", true),
              ]),
              thread("docs/notes.md", [comment("Gone", true)]),
            ],
          },
        ],
      });

      expect(manifest).toEqual({
        version: 1,
        exportedAt: "2026-11-14T10:00:00.000Z",
        tasks: [
          {
            folder: "rate-limit-the-login",
            title: "Rate limit the login",
            repo: "platform",
            branch: "ada/rate-limit-the-login",
            state: "off",
            archivedAt: "2026-11-14T10:00:00.000Z",
            createdAt: "2026-11-13T09:30:00.000Z",
            updatedAt: "2026-11-14T10:00:00.000Z",
            documents: [{ file: "plan.md", size: 12, sha256: "abc" }],
            threads: [
              {
                file: "plan.md",
                anchor: "the plan",
                createdAt: "2026-11-13T09:30:00.000Z",
                resolvedAt: null,
                comments: [
                  {
                    author: "Ada Lovelace",
                    body: "Looks good",
                    createdAt: "2026-11-13T09:30:00.000Z",
                    editedAt: null,
                  },
                ],
              },
            ],
          },
        ],
      });
    });

    it("keeps the dates a thread and a comment were resolved and edited, and no file for a thread on a document not in the export", () => {
      const manifest = manifests.manifest({
        exportedAt: LATER,
        tasks: [
          {
            folder: "t",
            task: TASK,
            files: new Map(),
            documents: [],
            threads: [
              {
                ...thread("docs/notes.md", [
                  { ...comment("Edited"), editedAt: LATER },
                ]),
                resolvedAt: LATER,
              },
            ],
          },
        ],
      });

      expect(manifest.tasks[0]?.threads).toEqual([
        {
          file: null,
          anchor: "the plan",
          createdAt: "2026-11-13T09:30:00.000Z",
          resolvedAt: "2026-11-14T10:00:00.000Z",
          comments: [
            {
              author: "Ada Lovelace",
              body: "Edited",
              createdAt: "2026-11-13T09:30:00.000Z",
              editedAt: "2026-11-14T10:00:00.000Z",
            },
          ],
        },
      ]);
    });
  });
});

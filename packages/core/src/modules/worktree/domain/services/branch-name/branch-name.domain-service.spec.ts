import { BranchNameDomainService } from "@repo/core/modules/worktree/domain/services/branch-name/branch-name.domain-service";
import { describe, expect, it } from "vitest";

const NOTHING_TAKEN = { branches: [], folders: [] };

describe("BranchNameDomainService", () => {
  const branchName = new BranchNameDomainService();

  function name(
    title: string,
    taken: { branches?: string[]; folders?: string[] } = {},
  ) {
    return branchName.name({
      userName: "Ada Lovelace",
      osUserName: "ada",
      title,
      taken: { ...NOTHING_TAKEN, ...taken },
    });
  }

  describe("the first name", () => {
    it("takes the first word of the git name, in lowercase", () => {
      expect(
        branchName.firstName({ userName: "Ada Lovelace", osUserName: "x" }),
      ).toBe("ada");
    });

    it("drops accents and keeps letters and digits only", () => {
      expect(
        branchName.firstName({
          userName: "  Élodie-Ç2 Durand",
          osUserName: null,
        }),
      ).toBe("elodie-c2");
    });

    it("falls back to the name on this device, then to task", () => {
      expect(branchName.firstName({ userName: null, osUserName: "Jdoe" })).toBe(
        "jdoe",
      );
      expect(branchName.firstName({ userName: "  ", osUserName: "jdoe" })).toBe(
        "jdoe",
      );
      expect(branchName.firstName({ userName: "李", osUserName: "" })).toBe(
        "task",
      );
      expect(branchName.firstName({ userName: null, osUserName: null })).toBe(
        "task",
      );
    });
  });

  describe("the slug", () => {
    it("makes a branch of the first name and the first line of the title", () => {
      expect(name("Rate limiting on the public API")).toEqual({
        branch: "ada/rate-limiting-on-the-public-api",
        slug: "rate-limiting-on-the-public-api",
      });
    });

    it("reads only the first line that is not blank, in ASCII", () => {
      expect(name("\n  \nCafé crème: fix it!\nand more").slug).toBe(
        "cafe-creme-fix-it",
      );
    });

    it("cuts at 40 characters on a word", () => {
      const { slug } = name(
        "Migrate the cron jobs of billing to the new queue system",
      );

      expect(slug).toBe("migrate-the-cron-jobs-of-billing-to-the");
      expect(slug.length).toBeLessThanOrEqual(40);
    });

    it("keeps a word that ends exactly at 40 characters", () => {
      const title = `${"a".repeat(35)} bbbb cc`;

      expect(name(title).slug).toBe(`${"a".repeat(35)}-bbbb`);
    });

    it("cuts a single long word at 40 characters", () => {
      expect(name("x".repeat(60)).slug).toBe("x".repeat(40));
    });

    it("keeps the whole words of a title of exactly 40 characters", () => {
      const title = `${"a".repeat(35)} bbbb`;

      expect(name(title).slug).toBe(`${"a".repeat(35)}-bbbb`);
    });

    it("never cuts a word in two when the title has another break", () => {
      expect(name(`ab ${"c".repeat(50)}`).slug).toBe("ab");
      expect(name(`a ${"c".repeat(50)}`).slug).toBe("a");
      expect(name(`${"a".repeat(38)} bcd efg`).slug).toBe("a".repeat(38));
    });

    it("names the task when nothing is left of the title", () => {
      expect(name("¿¡!").slug).toBe("task");
      expect(name("").slug).toBe("task");
    });
  });

  describe("a name already taken", () => {
    it("adds -2 when the branch exists, whatever its case", () => {
      expect(name("Fix", { branches: ["Ada/Fix"] })).toEqual({
        branch: "ada/fix-2",
        slug: "fix-2",
      });
    });

    it("adds -2 when the folder exists, and -3 when -2 is taken too", () => {
      expect(name("Fix", { folders: ["fix"] }).slug).toBe("fix-2");
      expect(
        name("Fix", { branches: ["ada/fix-2"], folders: ["FIX"] }).slug,
      ).toBe("fix-3");
    });

    it("steps over a taken branch among others", () => {
      expect(name("Fix", { branches: ["main", "ada/fix", "zed"] }).slug).toBe(
        "fix-2",
      );
    });

    it("steps over a branch that a branch of the same path would clash with", () => {
      expect(name("Fix", { branches: ["ada/fix/old"] }).slug).toBe("fix-2");
    });

    it("finds a free name after more than a hundred tasks of one slug", () => {
      const slugs = Array.from({ length: 150 }, (_none, index) =>
        index === 0 ? "task" : `task-${String(index + 1)}`,
      );

      expect(
        name("修复登录", {
          branches: slugs.map((slug) => `ada/${slug}`),
          folders: slugs,
        }),
      ).toEqual({ branch: "ada/task-151", slug: "task-151" });
    });

    it("gives up after a hundred tries, when a branch named after the first name blocks every one", () => {
      expect(name("Fix", { branches: ["ada"] })).toEqual({
        branch: "ada/fix-100",
        slug: "fix-100",
      });
    });
  });
});

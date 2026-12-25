import { Injectable } from "@nestjs/common";

const SLUG_LENGTH = 40;
const ATTEMPTS_WHEN_BLOCKED = 100;
const FALLBACK = "task";

export interface FirstNameInput {
  userName: string | null;
  osUserName: string | null;
}

export interface BranchNameInput extends FirstNameInput {
  title: string;
  taken: { branches: readonly string[]; folders: readonly string[] };
}

export interface BranchName {
  branch: string;
  slug: string;
}

function clean(text: string): string {
  return text
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replaceAll(/^-+|-+$/gu, "");
}

function cut(slug: string): string {
  if (slug.length <= SLUG_LENGTH) {
    return slug;
  }
  const head = slug.slice(0, SLUG_LENGTH + 1);
  const lastBreak = head.lastIndexOf("-");
  const kept =
    slug[SLUG_LENGTH] === "-" || lastBreak <= 0
      ? slug.slice(0, SLUG_LENGTH)
      : head.slice(0, lastBreak);
  return kept.replaceAll(/-+$/gu, "");
}

function clashes(wanted: string, existing: string): boolean {
  const [shorter, longer] =
    wanted.length <= existing.length ? [wanted, existing] : [existing, wanted];
  return shorter === longer || longer.startsWith(`${shorter}/`);
}

@Injectable()
export class BranchNameDomainService {
  public firstName({ userName, osUserName }: FirstNameInput): string {
    const [firstWord = ""] = (userName ?? "").trim().split(/\s+/u);
    const fromGit = clean(firstWord);
    if (fromGit !== "") {
      return fromGit;
    }
    const fromSystem = clean(osUserName ?? "");
    return fromSystem === "" ? FALLBACK : fromSystem;
  }

  public name(input: BranchNameInput): BranchName {
    const firstName = this.firstName(input);
    const base = this.slug(input.title);
    const branches = input.taken.branches.map((name) => name.toLowerCase());
    const folders = new Set(
      input.taken.folders.map((name) => name.toLowerCase()),
    );
    const attempts = branches.includes(firstName)
      ? ATTEMPTS_WHEN_BLOCKED
      : branches.length + folders.size + 1;
    let candidate: BranchName = { branch: `${firstName}/${base}`, slug: base };
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const slug = attempt === 1 ? base : `${base}-${attempt}`;
      candidate = { branch: `${firstName}/${slug}`, slug };
      const branch = candidate.branch.toLowerCase();
      const free =
        !folders.has(slug) &&
        !branches.some((existing) => clashes(branch, existing));
      if (free) {
        return candidate;
      }
    }
    return candidate;
  }

  private slug(title: string): string {
    const firstLine =
      title.split("\n").find((line) => line.trim() !== "") ?? "";
    const slug = cut(clean(firstLine));
    return slug === "" ? FALLBACK : slug;
  }
}

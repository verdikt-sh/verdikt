import { Injectable } from "@nestjs/common";
import {
  holdsProtected,
  isProtectedName,
} from "@repo/core/libs/fs/protected-names";

export interface SearchedInput {
  ignored: readonly string[];
  named: readonly string[];
  matches: (path: string) => boolean;
}

export interface Searched {
  paths: string[];
  held: string[];
}

function foldersOver(path: string): string[] {
  const names = path.split("/").slice(0, -1);
  return names.map((_, index) => names.slice(0, index + 1).join("/"));
}

function withoutSlash(path: string): string {
  return path.replace(/\/$/u, "");
}

@Injectable()
export class IgnoredSearchDomainService {
  public among({ ignored, named, matches }: SearchedInput): Searched {
    const closed = this.foldersHoldingProtected(named);
    const overClosed = new Set([...closed].flatMap(foldersOver));
    const searched: Searched = { paths: [], held: [] };
    const taken = new Set<string>();
    const take = (path: string): void => {
      taken.add(path);
      const isHeld = closed.has(path) || overClosed.has(path);
      (isHeld ? searched.held : searched.paths).push(path);
    };
    const tops = new Set(
      ignored
        .map(withoutSlash)
        .filter((path) => !path.split("/").some(isProtectedName)),
    );
    for (const top of tops) {
      if (matches(top)) {
        take(top);
      }
    }
    for (const path of named.toSorted()) {
      const over = foldersOver(path);
      const from = over.findIndex((folder) => tops.has(folder));
      const isOpen =
        from !== -1 &&
        !over
          .slice(from)
          .some((folder) => taken.has(folder) || closed.has(folder));
      if (isOpen && !taken.has(path) && matches(path)) {
        take(path);
      }
    }
    return searched;
  }

  private foldersHoldingProtected(
    named: readonly string[],
  ): ReadonlySet<string> {
    const names = Map.groupBy(named, (path) =>
      path.slice(0, Math.max(0, path.lastIndexOf("/"))),
    );
    return new Set(
      [...names].flatMap(([folder, paths]) =>
        holdsProtected(paths.map((path) => path.slice(folder.length + 1)))
          ? [folder]
          : [],
      ),
    );
  }
}

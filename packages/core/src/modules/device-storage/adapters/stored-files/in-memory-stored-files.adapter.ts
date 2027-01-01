import type {
  NamedInFolders,
  PathsInFolder,
  StoredFilesPort,
} from "@repo/core/modules/device-storage/adapters/stored-files/stored-files.port";

export class InMemoryStoredFilesAdapter implements StoredFilesPort {
  public readonly files = new Map<string, number>();
  public readonly written = new Map<string, number>();

  public bytesOf(
    paths: readonly string[],
  ): Promise<ReadonlyMap<string, number>> {
    return Promise.resolve(
      new Map(
        paths.flatMap((path) => {
          const held = this.under(path);
          return held.length === 0
            ? []
            : [[path, held.reduce((sum, [, bytes]) => sum + bytes, 0)]];
        }),
      ),
    );
  }

  public bytesInside({
    folder,
    paths,
  }: PathsInFolder): Promise<ReadonlyMap<string, number>> {
    return this.bytesOf([folder, ...paths.map((path) => `${folder}/${path}`)]);
  }

  public writtenAtOf(
    paths: readonly string[],
  ): Promise<ReadonlyMap<string, number>> {
    return Promise.resolve(
      new Map(
        paths.flatMap((path) =>
          this.under(path).length === 0
            ? []
            : [[path, this.written.get(path) ?? 0]],
        ),
      ),
    );
  }

  public namesIn(folder: string): Promise<string[]> {
    const names = this.under(folder)
      .filter(([path]) => path !== folder)
      .map(([path]) => path.slice(folder.length + 1).split("/")[0] ?? "");
    return Promise.resolve([...new Set(names)].toSorted());
  }

  public namedIn({ folders, names }: NamedInFolders): Promise<string[]> {
    const patterns = names.map(
      (name) =>
        new RegExp(
          `/${name.replaceAll(/[$()+.?[\\\]^{|}]/gu, "\\$&").replaceAll("*", name.includes("/") ? ".*" : "[^/]*")}$`,
          "isu",
        ),
    );
    const found = folders.flatMap((folder) =>
      this.under(folder).flatMap(([path]) => {
        const inside = path.slice(folder.length + 1).split("/");
        return path === folder
          ? [folder]
          : [
              folder,
              ...inside.map(
                (_, index) =>
                  `${folder}/${inside.slice(0, index + 1).join("/")}`,
              ),
            ];
      }),
    );
    return Promise.resolve(
      [...new Set(found)].filter((path) =>
        patterns.some((pattern) => pattern.test(path)),
      ),
    );
  }

  public remove(paths: readonly string[]): Promise<void> {
    for (const path of paths) {
      for (const [held] of this.under(path)) {
        this.files.delete(held);
      }
    }
    return Promise.resolve();
  }

  private under(path: string): [string, number][] {
    return [...this.files].filter(
      ([held]) => held === path || held.startsWith(`${path}/`),
    );
  }
}

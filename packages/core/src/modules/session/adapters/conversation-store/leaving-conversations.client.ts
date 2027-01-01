import {
  mkdir,
  open,
  readFile,
  rename,
  rm,
  rmdir,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

import type { SetAsideOutcome } from "@repo/core/libs/fs/leave-once-confirmed";
import { syncFolders } from "@repo/core/libs/fs/sync-folder";
import {
  exists,
  FILE_MODE,
  regularFile,
  type Source,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-files.client";
import {
  asideOf,
  besideOf,
  leavingNameOf,
  targetOf,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.constants";
import type {
  BroughtConversation,
  ConversationLeavingPort,
  HeldOfProven,
  LeavingConversation,
  LocatedConversation,
  ProvenConversation,
  ProvenPutBack,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import {
  type ConversationManifest,
  type LeavingFiles,
  leavingFilesJson,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.schema";
import type { KeptCopies } from "@repo/core/modules/session/adapters/conversation-store/kept-copies.client";
import { ProvenConversationClient } from "@repo/core/modules/session/adapters/conversation-store/proven-conversation.client";
import {
  COMPANIONS,
  databaseSource,
} from "@repo/core/modules/session/adapters/conversation-store/sqlite-snapshot.client";

const JOURNAL = "leaving.json";

const HOST_COPY = "copy";

export interface LeavingConversationsOptions {
  root: string;
  kept: KeptCopies;
  isInUse: (sessionId: string) => boolean;
  inTurn: <Result>(work: () => Promise<Result>) => Promise<Result>;
}

interface AgentFile {
  from: string;
  isDatabase: boolean;
  source: Source;
}

async function sourceOf(
  file: string,
  { isDatabase }: Pick<AgentFile, "isDatabase">,
): Promise<Source | null> {
  return isDatabase ? databaseSource(file) : regularFile(file);
}

async function isAsKept(file: string, kept: AgentFile): Promise<boolean> {
  const found = await sourceOf(file, kept);
  return (
    found?.size === kept.source.size && found.mtimeMs === kept.source.mtimeMs
  );
}

async function renamesOf(
  { from, isDatabase }: AgentFile,
  to: string,
): Promise<{ from: string; to: string }[]> {
  const renames = [{ from, to }];
  for (const companion of isDatabase ? COMPANIONS : []) {
    if (await exists(`${from}${companion}`)) {
      renames.push({ from: `${from}${companion}`, to: `${to}${companion}` });
    }
  }
  return renames;
}

async function removeIfEmpty(folder: string): Promise<void> {
  await rmdir(folder).catch(() => null);
}

function foldersBetween(root: string, file: string): string[] {
  const folder = dirname(file);
  return folder.startsWith(`${root}/`)
    ? [folder, ...foldersBetween(root, folder)]
    : [];
}

function foldersOf(
  place: LocatedConversation,
  files: readonly string[],
): string[] {
  const own = place.beside
    .filter(({ mentioned }) => mentioned === null)
    .map(({ folder }) => folder);
  const inside = files.flatMap((file) => {
    const root = own.find((folder) => file.startsWith(`${folder}/`));
    return root === undefined ? [] : foldersBetween(root, file);
  });
  return [...new Set([...inside, ...own, besideOf(place)])].toSorted(
    (one, other) => other.length - one.length,
  );
}

const CHECKS = "checks";

export class LeavingConversationsClient implements ConversationLeavingPort {
  private readonly proven: ProvenConversationClient;

  public constructor(private readonly options: LeavingConversationsOptions) {
    this.proven = new ProvenConversationClient(join(options.root, CHECKS));
  }

  public setAside(
    sessionId: string,
    leaving: LeavingConversation,
  ): Promise<SetAsideOutcome> {
    return this.options.inTurn(async () => {
      const manifest = await this.options.kept.manifestOf(sessionId);
      if (
        manifest?.copy !== leaving.copy ||
        this.options.isInUse(sessionId) ||
        (await this.journalOf(leaving.leavingId)) !== null
      ) {
        return "changed";
      }
      const agentFiles = await this.agentFilesOf(manifest, leaving.place);
      if (agentFiles === "changed") {
        return "changed";
      }
      const aside = await this.moveAside(sessionId, {
        leaving,
        agentFiles,
      }).catch((error: unknown) => ({ stuck: error }));
      if (aside !== "set-aside") {
        await this.putBackNow(leaving.leavingId);
      }
      return aside;
    });
  }

  public putBack(leavingId: string): Promise<void> {
    return this.options.inTurn(() => this.putBackNow(leavingId));
  }

  public async drop(leavingId: string): Promise<void> {
    const leaving = await this.journalOf(leavingId);
    if (leaving === null) {
      return;
    }
    for (const { to } of leaving.files) {
      await rm(to, { force: true });
    }
    for (const folder of leaving.folders) {
      await removeIfEmpty(folder);
    }
    await this.close(leavingId);
  }

  public holds(proven: ProvenConversation): Promise<HeldOfProven> {
    return this.proven.holds(proven);
  }

  public putProvenBack(
    brought: BroughtConversation,
    proven: ProvenConversation,
  ): Promise<ProvenPutBack> {
    return this.proven.putBack(brought, proven);
  }

  private async close(leavingId: string): Promise<void> {
    const folder = this.folderOf(leavingId);
    await rm(join(folder, HOST_COPY), { recursive: true, force: true });
    await rm(folder, { recursive: true, force: true });
  }

  private folderOf(leavingId: string): string {
    return join(this.options.root, leavingId);
  }

  private async agentFilesOf(
    manifest: ConversationManifest,
    place: LocatedConversation | null,
  ): Promise<AgentFile[] | "changed"> {
    if (place === null) {
      return [];
    }
    const own = place.beside.filter(({ mentioned }) => mentioned === null);
    const files: AgentFile[] = [
      { from: place.file, isDatabase: false, source: manifest.source },
      ...(manifest.beside?.files ?? []).flatMap(
        ({ path, isDatabase, source }) => {
          const target = targetOf(own, path);
          return target === null
            ? []
            : [{ from: target.file, isDatabase, source }];
        },
      ),
    ];
    const here: AgentFile[] = [];
    for (const file of files) {
      if (!(await exists(file.from))) {
        continue;
      }
      if (!(await isAsKept(file.from, file))) {
        return "changed";
      }
      here.push(file);
    }
    return here;
  }

  private async moveAside(
    sessionId: string,
    {
      leaving: { leavingId, place },
      agentFiles,
    }: { leaving: LeavingConversation; agentFiles: readonly AgentFile[] },
  ): Promise<"changed" | "set-aside"> {
    const taken = agentFiles.map((file, index) => ({
      file,
      to: leavingNameOf(file.from, { leavingId, index }),
    }));
    const renames = (
      await Promise.all(taken.map(({ file, to }) => renamesOf(file, to)))
    ).flat();
    await this.write(leavingId, {
      sessionId,
      files: renames,
      folders:
        place === null
          ? []
          : foldersOf(
              place,
              renames.map(({ from }) => from),
            ),
    });
    await rename(
      this.options.kept.folderOf(sessionId),
      join(this.folderOf(leavingId), HOST_COPY),
    );
    for (const { from, to } of renames) {
      await rename(from, to);
    }
    for (const { file, to } of taken) {
      if ((await exists(file.from)) || !(await isAsKept(to, file))) {
        return "changed";
      }
    }
    await syncFolders([
      this.folderOf(leavingId),
      this.options.root,
      dirname(this.options.kept.folderOf(sessionId)),
      ...renames.map(({ from }) => dirname(from)),
    ]);
    return "set-aside";
  }

  private async write(leavingId: string, files: LeavingFiles): Promise<void> {
    await mkdir(this.folderOf(leavingId), { recursive: true });
    const path = join(this.folderOf(leavingId), JOURNAL);
    const temporary = `${path}.tmp`;
    await writeFile(temporary, leavingFilesJson.stringify(files), {
      mode: FILE_MODE,
    });
    const written = await open(temporary);
    try {
      await written.sync();
    } finally {
      await written.close();
    }
    await rename(temporary, path);
    await syncFolders([
      this.folderOf(leavingId),
      this.options.root,
      dirname(this.options.root),
    ]);
  }

  private async journalOf(leavingId: string): Promise<LeavingFiles | null> {
    const path = join(this.folderOf(leavingId), JOURNAL);
    if (!(await exists(path))) {
      return null;
    }
    return leavingFilesJson.parse(await readFile(path, "utf8"));
  }

  private async putBackNow(leavingId: string): Promise<void> {
    const leaving = await this.journalOf(leavingId);
    if (leaving === null) {
      return;
    }
    for (const { from, to } of leaving.files) {
      if (!(await exists(to))) {
        continue;
      }
      if (await exists(from)) {
        await rename(from, asideOf(from));
      }
      await mkdir(dirname(from), { recursive: true });
      await rename(to, from);
    }
    const { kept } = this.options;
    const { sessionId } = leaving;
    const copy = join(this.folderOf(leavingId), HOST_COPY);
    if (await exists(copy)) {
      if ((await kept.manifestOf(sessionId)) !== null) {
        return;
      }
      await rm(kept.folderOf(sessionId), { recursive: true, force: true });
      await rename(copy, kept.folderOf(sessionId));
    }
    await syncFolders([
      dirname(kept.folderOf(sessionId)),
      ...leaving.files.map(({ from }) => dirname(from)),
    ]);
    await this.close(leavingId);
  }
}

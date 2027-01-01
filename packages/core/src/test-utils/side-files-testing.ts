import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";

import type { AgentSidePlace } from "@repo/core/modules/agent-provider/agent-provider.service";
import { CoreConversationDownloadModule } from "@repo/core/modules/conversation-download/conversation-download.module";
import {
  MASKED_PLACES_REPOSITORY,
  type MaskedPlacesRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/masked-places/masked-places.repository.port";
import {
  SIDE_UPLOAD_REPOSITORY,
  type SideUploadRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/side-upload/side-upload.repository.port";
import type { MaskedPlacesAggregate } from "@repo/core/modules/conversation-upload/domain/masked-places/masked-places.aggregate";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import type {
  PutConversationChunkRefusal,
  ServerAnswer,
  SideFileChunkUpload,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  CONVERSATION_STORE_PORT,
  type ConversationStorePort,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { ConversationKeptEvent } from "@repo/core/modules/session/domain/session/conversation-kept.event";
import { ConversationHomeService } from "@repo/core/modules/session/services/conversation-home/conversation-home.service";
import { conversationsOfAgent } from "@repo/core/test-utils/agent-testing";
import {
  bootUploads,
  UPLOAD_TASK,
  type UploadBed,
} from "@repo/core/test-utils/conversation-upload-testing";
import { chooseSending } from "@repo/core/test-utils/sending-testing";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import { firstSessionIdOf } from "@repo/core/test-utils/task-creation-testing";
import {
  CONVERSATION_READING_FEATURE,
  CONVERSATION_SIDE_FILES_FEATURE,
  CONVERSATIONS_FEATURE,
} from "@repo/server-contract/protocol";
import Database from "better-sqlite3";
import { vi } from "vitest";

const unzip = promisify(gunzip);

export const SIDE_SESSION = firstSessionIdOf(UPLOAD_TASK);

export const SIDE_FEATURES = [
  CONVERSATIONS_FEATURE,
  CONVERSATION_READING_FEATURE,
  CONVERSATION_SIDE_FILES_FEATURE,
];

const SAID = '{"type":"user"}\n';

export type SideAnswer = (
  chunk: SideFileChunkUpload,
) => ServerAnswer<null, PutConversationChunkRefusal> | null;

export class SideFilesBed {
  public readonly sent: SideFileChunkUpload[] = [];
  private answer: SideAnswer = () => null;

  public constructor(
    public readonly uploads: UploadBed,
    private readonly directory: string,
    public readonly conversationId: string,
  ) {}

  public answerWith(answer: SideAnswer): void {
    this.answer = answer;
  }

  public choose(sends: boolean): Promise<void> {
    return chooseSending(this.uploads.module, {
      orgId: CONNECTED_ORGANISATION_ID,
      send: { side: sends },
    });
  }

  public get file(): string {
    return join(
      this.directory,
      "projects",
      "-work",
      `${this.conversationId}.jsonl`,
    );
  }

  public get databaseFile(): string {
    return join(this.directory, "sessions", "session.sqlite");
  }

  public pathOf(path: string): string {
    return path === "session/session.sqlite"
      ? this.databaseFile
      : join(dirname(this.file), this.conversationId, path);
  }

  public async converse(text = SAID): Promise<void> {
    this.uploads.files.write(this.file, Buffer.from(text));
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(this.file, text);
  }

  public async write(
    path: string,
    content: string | Uint8Array,
  ): Promise<void> {
    await mkdir(dirname(this.pathOf(path)), { recursive: true });
    await writeFile(this.pathOf(path), content);
  }

  public read(path: string): Promise<Buffer> {
    return readFile(this.pathOf(path));
  }

  public async withDatabase(...values: (string | Uint8Array)[]): Promise<void> {
    const place: AgentSidePlace = {
      name: "session",
      folder: dirname(this.databaseFile),
      needed: ["session.sqlite"],
      databases: ["session.sqlite"],
      leftOut: ["-wal", "-shm"],
      mentioned: null,
    };
    Object.assign(conversationsOfAgent(this.uploads.module), {
      sidePlaces: () => [place],
    });
    await mkdir(place.folder, { recursive: true });
    const database = new Database(this.databaseFile);
    database.exec("CREATE TABLE IF NOT EXISTS item (value BLOB)");
    for (const value of values) {
      database.prepare("INSERT INTO item VALUES (?)").run(value);
    }
    database.close();
  }

  public async lose(): Promise<void> {
    await this.uploads.files.remove(this.file);
    await rm(join(this.directory, "projects"), { recursive: true });
    await rm(dirname(this.databaseFile), { recursive: true, force: true });
    await rm(join(this.directory, "conversations"), {
      recursive: true,
      force: true,
    });
  }

  public async kept(): Promise<void> {
    await this.copied();
    await this.uploads.uploads.handle(
      new ConversationKeptEvent(
        UPLOAD_TASK,
        SIDE_SESSION,
        this.conversationId,
        this.file,
      ),
    );
  }

  public settle(): Promise<void> {
    return this.uploads.settle();
  }

  public async copied(): Promise<void> {
    const { module, clock } = this.uploads;
    const sessions = module.get<symbol, SessionRepositoryPort>(
      SESSION_REPOSITORY,
    );
    const session = await sessions.getById(SIDE_SESSION);
    const place =
      session === null
        ? null
        : module.get(ConversationHomeService).placeOf(session);
    if (place !== null) {
      await module
        .get<symbol, ConversationStorePort>(CONVERSATION_STORE_PORT)
        .keep(SIDE_SESSION, { place, at: clock.now() });
    }
  }

  public async toThePast(): Promise<void> {
    const storage = this.uploads.module.get(DeviceStorageService, {
      strict: false,
    });
    await vi.waitFor(
      async () => {
        this.uploads.clock.advance(2000);
        await this.settle();
        if (
          (await storage.pastOwed(CONNECTED_ORGANISATION_ID, "side")) !== null
        ) {
          throw new Error("files beside past conversations are still owed");
        }
      },
      { timeout: 10_000 },
    );
  }

  public async states(): Promise<Record<string, string>> {
    const sides = this.uploads.module.get<symbol, SideUploadRepositoryPort>(
      SIDE_UPLOAD_REPOSITORY,
    );
    return Object.fromEntries(
      (await sides.findAll()).map(({ path, state }) => [path, state]),
    );
  }

  public async copyId(): Promise<string> {
    const [upload] = await this.uploads.rows();
    if (upload === undefined) {
      throw new Error("nothing was uploaded");
    }
    return upload.copyId;
  }

  public async contentSent(path: string): Promise<string> {
    const pieces = await Promise.all(
      this.sent
        .filter((chunk) => chunk.path === path)
        .map(({ gzip }) => unzip(gzip)),
    );
    return Buffer.concat(pieces).toString("utf8");
  }

  public async maskedPlaces(): Promise<MaskedPlacesAggregate[]> {
    return this.placesRepository.findAll();
  }

  public async forgetMaskedPlaces(): Promise<void> {
    for (const places of await this.maskedPlaces()) {
      await this.placesRepository.delete(places);
    }
  }

  private get placesRepository(): MaskedPlacesRepositoryPort {
    return this.uploads.module.get<symbol, MaskedPlacesRepositoryPort>(
      MASKED_PLACES_REPOSITORY,
      { strict: false },
    );
  }

  public close(): Promise<void> {
    vi.restoreAllMocks();
    return this.uploads.module.close();
  }

  public async started(): Promise<void> {
    const sessions = this.uploads.module.get<symbol, SessionRepositoryPort>(
      SESSION_REPOSITORY,
    );
    const session = await sessions.getById(SIDE_SESSION);
    session?.start(this.uploads.clock.now());
    if (session !== null) {
      await sessions.save(session);
    }
  }

  public watch(): void {
    const copies = this.uploads.api.conversationCopies;
    const append = copies.appendSide.bind(copies);
    vi.spyOn(copies, "appendSide").mockImplementation((session, chunk) => {
      const answer = this.answer(chunk);
      if (answer !== null) {
        return Promise.resolve(answer);
      }
      this.sent.push(chunk);
      return append(session, chunk);
    });
  }
}

export type EarlierBed = Partial<Pick<UploadBed, "api" | "files">>;

type SideFilesOptions = Pick<
  Parameters<typeof bootUploads>[0],
  "api" | "files" | "imports"
>;

export async function bootSideFiles(
  directory: string,
  { imports = [], ...earlier }: SideFilesOptions = {},
): Promise<SideFilesBed> {
  const uploads = await bootUploads({
    directory,
    ...earlier,
    imports: [CoreConversationDownloadModule, ...imports],
  });
  await uploads.connect();
  const conversationId = await uploads.converse({
    taskId: UPLOAD_TASK,
    file: join(directory, "projects", "-work", "unnamed.jsonl"),
  });
  const bed = new SideFilesBed(uploads, directory, conversationId);
  await uploads.converse({ taskId: UPLOAD_TASK, file: bed.file });
  await bed.started();
  bed.watch();
  await bed.choose(true);
  return bed;
}

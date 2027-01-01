import { Inject, Injectable } from "@nestjs/common";
import { inBatches } from "@repo/core/libs/async/in-batches";
import { InFlight } from "@repo/core/libs/async/in-flight";
import {
  type DocumentReading,
  DocumentService,
} from "@repo/core/modules/document/document.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type {
  MemberDocumentFacts,
  MemberTaskDetail,
} from "@repo/core/modules/team/domain/board/board.types";
import {
  MemberDocumentMismatchException,
  MemberDocumentUnavailableException,
} from "@repo/core/modules/team/domain/member-document/member-document.exceptions";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";
import { LockedCopiesFilesService } from "@repo/core/modules/team/services/locked-copies/locked-copies-files.service";
import { MemberDocumentChangesService } from "@repo/core/modules/team/services/member-document-changes/member-document-changes.service";
import { MemberDocumentCopyFilesService } from "@repo/core/modules/team/services/member-document-copy/member-document-copy-files.service";
import { MemberDocumentRoomService } from "@repo/core/modules/team/services/member-document-room/member-document-room.service";
import { MemberDocumentLoadsService } from "@repo/core/modules/team/services/member-document-states/member-document-loads.service";
import {
  MEMBER_DOCUMENT_SOURCE,
  type MemberDocumentSourcePort,
} from "@repo/core/modules/team/services/member-document/member-document-source.port";
import type {
  CopyHome,
  LoadOutcome,
  MemberDocumentInput,
  MemberDocumentKeepOutcome,
  MemberDocumentKeeping,
  MemberDocumentLoadOptions,
  MemberDocumentsLoaded,
  ObtainedBytes,
} from "@repo/core/modules/team/services/member-document/member-document.types";
import { documentContentHash } from "@repo/server-contract/document-content";
import { isTextDocumentKind } from "@repo/server-contract/document-path";

const LOADS_AT_ONCE = 4;

const READINGS_KEPT = 4096;

const NO_BYTES = new Uint8Array();

function readingKeyOf({ path, contentHash }: MemberDocumentFacts): string {
  return `${contentHash}\u0000${path}`;
}

@Injectable()
export class MemberDocumentService {
  readonly #fetching = new Map<string, Promise<Uint8Array | null>>();
  readonly #obtaining = new Map<string, Promise<ObtainedBytes | null>>();
  readonly #readings = new Map<string, DocumentReading | null>();
  readonly #demands = new InFlight();
  private readonly logger: LoggerPort;

  public constructor(
    private readonly board: BoardService,
    @Inject(MEMBER_DOCUMENT_SOURCE)
    private readonly source: MemberDocumentSourcePort,
    private readonly documents: DocumentService,
    private readonly files: LockedCopiesFilesService,
    private readonly copyFiles: MemberDocumentCopyFilesService,
    private readonly loads: MemberDocumentLoadsService,
    private readonly room: MemberDocumentRoomService,
    private readonly changes: MemberDocumentChangesService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "team" });
  }

  public obtain(document: MemberDocumentFacts): Promise<Uint8Array | null> {
    return this.#demands.track(() => this.obtainNow(document));
  }

  public pathOf(input: MemberDocumentInput): Promise<string | null> {
    return this.#demands.track(() => this.pathNow(input));
  }

  public bytesOfDocument(
    document: MemberDocumentFacts,
  ): Promise<Uint8Array | null> {
    return this.#demands.track(() => this.bytesNow(document));
  }

  public load(
    documents: readonly MemberDocumentFacts[],
    options: MemberDocumentLoadOptions = {},
  ): Promise<MemberDocumentsLoaded> {
    return this.#demands.track(() => this.loadNow(documents, options));
  }

  public settled(): Promise<void> {
    return this.#demands.settled();
  }

  public async keep({
    orgId,
    taskId,
    document,
    isAsked,
  }: MemberDocumentKeeping): Promise<MemberDocumentKeepOutcome> {
    const place = { orgId, taskId, file: this.files.copyOf(document.path) };
    const { path, contentHash } = document;
    const home = { place, path, contentHash, keeps: true, copied: null };
    if (await this.copyFiles.isHeld(home)) {
      return "kept";
    }
    if (!(await this.room.fits(document.size))) {
      return "no-room";
    }
    try {
      const copy = (await this.obtained(document, home))?.copy ?? "skipped";
      if (isAsked && copy === "kept") {
        await this.copyFiles.opened(home);
      }
      return copy;
    } catch (error) {
      if (error instanceof MemberDocumentMismatchException) {
        return "skipped";
      }
      throw error;
    }
  }

  public async withReadings(
    detail: MemberTaskDetail,
  ): Promise<MemberTaskDetail> {
    const unknown = detail.documents.filter(
      (document) =>
        isTextDocumentKind(document.kind) &&
        !this.#readings.has(readingKeyOf(document)),
    );
    const homes = await this.copyFiles.homesOf(unknown);
    const documents = await Promise.all(
      detail.documents.map(async (document) => {
        const reading = await this.readingOf(
          document,
          homes.get(document.id) ?? null,
        );
        return reading === null
          ? document
          : { ...document, title: reading.title, excerpt: reading.excerpt };
      }),
    );
    return { ...detail, documents };
  }

  private async obtainNow(
    document: MemberDocumentFacts,
  ): Promise<Uint8Array | null> {
    const home = await this.copyFiles.homeOf(document);
    const obtained = await this.bytesOf(document, home);
    if (obtained?.copy === "kept" && home !== null) {
      await this.copyFiles.opened(home);
    }
    return obtained?.bytes ?? null;
  }

  private async pathNow({
    taskId,
    path,
  }: MemberDocumentInput): Promise<string | null> {
    const document = await this.documentOf({ taskId, path });
    if (document === null) {
      return null;
    }
    const home = await this.copyFiles.homeOf(document);
    if (
      home === null ||
      (!home.keeps && home.copied !== document.contentHash)
    ) {
      return null;
    }
    try {
      const obtained = await this.bytesOf(document, home);
      if (obtained?.copy !== "kept") {
        return null;
      }
      await this.copyFiles.opened(home);
      return await this.copyFiles.pathOf(home);
    } catch (error) {
      if (
        error instanceof MemberDocumentUnavailableException ||
        error instanceof MemberDocumentMismatchException
      ) {
        return null;
      }
      throw error;
    }
  }

  private async bytesNow(
    document: MemberDocumentFacts,
  ): Promise<Uint8Array | null> {
    try {
      const [home, isReleased] = await Promise.all([
        this.copyFiles.homeOf(document),
        this.copyFiles.isReleased(document),
      ]);
      const obtained = await this.bytesOf(
        document,
        home !== null && isReleased ? { ...home, keeps: false } : home,
      );
      return obtained?.bytes ?? null;
    } catch (error) {
      this.logger.warn("a member document could not be copied", {
        err: error,
        documentId: document.id,
      });
      return null;
    }
  }

  private async loadNow(
    documents: readonly MemberDocumentFacts[],
    { signal }: MemberDocumentLoadOptions,
  ): Promise<MemberDocumentsLoaded> {
    const homes = await this.copyFiles.homesOf(documents);
    const outcomes = await inBatches(documents, {
      size: LOADS_AT_ONCE,
      signal,
      map: async (document) => ({
        hash: document.contentHash,
        loading: await this.loadOne(document, homes.get(document.id) ?? null),
      }),
    });
    return {
      loaded: outcomes.filter(({ loading }) => loading === "loaded").length,
      failed: outcomes
        .filter(({ loading }) => loading === "failed")
        .map(({ hash }) => hash),
    };
  }

  private async documentOf({
    taskId,
    path,
  }: MemberDocumentInput): Promise<MemberDocumentFacts | null> {
    const detail = await this.board.task(taskId);
    return (
      detail?.documents.find((candidate) => candidate.path === path) ?? null
    );
  }

  private async loadOne(
    document: MemberDocumentFacts,
    home: CopyHome | null,
  ): Promise<LoadOutcome> {
    if (!isTextDocumentKind(document.kind)) {
      return "held";
    }
    if (
      home?.copied === document.contentHash ||
      this.#readings.has(readingKeyOf(document))
    ) {
      return "held";
    }
    try {
      const obtained = await this.obtained(document, home);
      if (
        obtained === null ||
        (home?.keeps === true &&
          obtained.copy !== "kept" &&
          obtained.copy !== "no-room")
      ) {
        return "failed";
      }
      this.remember(document, obtained.bytes);
      if (home !== null && obtained.copy === "kept") {
        await this.copyFiles.opened(home);
      }
      return "loaded";
    } catch (error) {
      this.logger.warn("a member document could not be loaded", {
        err: error,
        documentId: document.id,
      });
      return "failed";
    }
  }

  private async readingOf(
    document: MemberDocumentFacts,
    home: CopyHome | null,
  ): Promise<DocumentReading | null> {
    if (!isTextDocumentKind(document.kind)) {
      return this.documents.readingOf({ path: document.path, bytes: NO_BYTES });
    }
    const known = this.#readings.get(readingKeyOf(document));
    if (known !== undefined) {
      return known;
    }
    const bytes =
      home === null ? null : await this.copyFiles.copied(document, home);
    return bytes === null ? null : this.remember(document, bytes);
  }

  private remember(
    document: MemberDocumentFacts,
    bytes: Uint8Array,
  ): DocumentReading | null {
    const reading = this.documents.readingOf({ path: document.path, bytes });
    this.#readings.set(readingKeyOf(document), reading);
    for (const [oldest] of this.#readings) {
      if (this.#readings.size <= READINGS_KEPT) {
        break;
      }
      this.#readings.delete(oldest);
    }
    return reading;
  }

  private async bytesOf(
    document: MemberDocumentFacts,
    home: CopyHome | null,
  ): Promise<ObtainedBytes | null> {
    const copied =
      home === null ? null : await this.copyFiles.copied(document, home);
    return copied === null
      ? this.obtained(document, home)
      : { bytes: copied, copy: "kept" };
  }

  private obtained(
    document: MemberDocumentFacts,
    home: CopyHome | null,
  ): Promise<ObtainedBytes | null> {
    const place = home === null ? document.id : JSON.stringify(home.place);
    const key = JSON.stringify([
      place,
      document.contentHash,
      home?.keeps ?? false,
    ]);
    const running = this.#obtaining.get(key);
    if (running !== undefined) {
      return running;
    }
    const obtaining = this.fetchAndKeep(document, home).finally(() => {
      this.#obtaining.delete(key);
    });
    this.#obtaining.set(key, obtaining);
    return obtaining;
  }

  private async fetchAndKeep(
    document: MemberDocumentFacts,
    home: CopyHome | null,
  ): Promise<ObtainedBytes | null> {
    const over = this.loads.begin(document.id);
    if (home !== null) {
      this.changes.moved(home.place.taskId);
    }
    try {
      const bytes = await this.fetched(document);
      if (bytes === null) {
        return null;
      }
      const copy =
        home?.keeps === true
          ? await this.copyFiles.keep({ document, home, bytes })
          : "skipped";
      return { bytes, copy };
    } finally {
      over();
      if (home !== null) {
        this.changes.moved(home.place.taskId);
      }
    }
  }

  private fetched(document: MemberDocumentFacts): Promise<Uint8Array | null> {
    const hash = document.contentHash;
    const running = this.#fetching.get(hash);
    if (running !== undefined) {
      return running;
    }
    const fetching = this.fetchChecked(document).finally(() => {
      this.#fetching.delete(hash);
    });
    this.#fetching.set(hash, fetching);
    return fetching;
  }

  private async fetchChecked(
    document: MemberDocumentFacts,
  ): Promise<Uint8Array | null> {
    const fetched = await this.source.fetch(document);
    if (fetched === null) {
      return null;
    }
    if ((await documentContentHash(fetched)) !== document.contentHash) {
      this.logger.warn("a member document did not match its content hash", {
        documentId: document.id,
      });
      throw new MemberDocumentMismatchException(
        "The member document did not match its content hash",
      );
    }
    return fetched;
  }
}

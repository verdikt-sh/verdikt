import { SyncService } from "@repo/core/modules/sync/sync.service";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import type { SideFilesBed } from "@repo/core/test-utils/side-files-testing";
import { vi } from "vitest";

export class DocumentsOnServer {
  public readonly files = new Map<string, string>();
  public isReachable = true;
  public updatedAt = "2026-01-01T00:00:00.000Z";

  public constructor(module: SideFilesBed["uploads"]["module"]) {
    const sync = module.get(SyncService, { strict: false });
    vi.spyOn(sync, "documentsOf").mockImplementation(() =>
      Promise.resolve(this.listed()),
    );
    vi.spyOn(sync, "readDocument").mockImplementation(({ document }) =>
      Promise.resolve(
        this.isReachable
          ? {
              kind: "read",
              bytes: Buffer.from(this.files.get(document.path) ?? ""),
            }
          : { kind: "unreachable" },
      ),
    );
  }

  private listed(): Awaited<ReturnType<SyncService["documentsOf"]>> {
    return this.isReachable
      ? {
          kind: "listed",
          identity: { orgId: CONNECTED_ORGANISATION_ID, owner: "alex" },
          documents: [...this.files].map(([path, text]) => ({
            id: path,
            path,
            contentHash: "",
            size: text.length,
            updatedAt: this.updatedAt,
          })),
        }
      : { kind: "unreachable" };
  }
}

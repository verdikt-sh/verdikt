import { SyncOrganisationMapper } from "@repo/core/modules/sync/mappers/sync-organisation.mapper";
import type { SyncOrganisationTable } from "@repo/db/sqlite/tables/sync-organisation.table";
import type { Selectable } from "kysely";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-11-14T10:00:00.000Z");
const mapper = new SyncOrganisationMapper();

function rowWith(
  upload: Partial<Selectable<SyncOrganisationTable>>,
): Selectable<SyncOrganisationTable> {
  return {
    org_id: "0190a3c2-7b1e-7c00-8000-00000000a001",
    owner: "0190a3c2-7b1e-7c00-8000-00000000b001",
    client_id: "0190a3c2-7b1e-7c00-8000-00000000c001",
    attached: true,
    stage: "uploading",
    upload_phase: null,
    upload_updated_at: null,
    upload_id: null,
    upload_json: null,
    last_mutation_id: 4,
    cursor: 0,
    last_synced_at: null,
    detached_at: null,
    leaving_at: null,
    created_at: AT,
    updated_at: AT,
    ...upload,
  };
}

describe("SyncOrganisationMapper", () => {
  it("reads an upload written before documents with no document sent yet", () => {
    const organisation = mapper.toDomain(
      rowWith({
        upload_phase: "comments",
        upload_json:
          '{"v":1,"value":{"since":null,"tasks":{"sent":3,"total":5}}}',
      }),
    );

    expect(organisation.upload).toEqual({
      since: null,
      phase: "comments",
      after: null,
      tasks: { sent: 3, total: 5 },
      documents: { sent: 0, total: 0 },
    });
  });

  it("writes and reads back an upload in a document phase", () => {
    const row = rowWith({
      upload_phase: "markdown",
      upload_updated_at: AT,
      upload_id: "0190a3c2-7b1e-7c00-8000-00000000d001",
      upload_json:
        '{"v":2,"value":{"since":null,"tasks":{"sent":5,"total":5},"documents":{"sent":2,"total":9}}}',
    });

    const organisation = mapper.toDomain(row);

    expect(organisation.upload?.documents).toEqual({ sent: 2, total: 9 });
    expect(mapper.toPersistence(organisation).upload_json).toBe(
      row.upload_json,
    );
  });
});

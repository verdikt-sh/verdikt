import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { MaskedPlacesAggregate } from "@repo/core/modules/conversation-upload/domain/masked-places/masked-places.aggregate";
import type { ConversationMaskedPlacesTable } from "@repo/db/sqlite/tables/conversation-masked-places.table";
import type { Selectable } from "kysely";
import { z } from "zod";

type StoredMaskedPlaces = Selectable<ConversationMaskedPlacesTable>;

const maskedPlaces = versionedJson(
  z.object({
    files: z.array(
      z.object({
        path: z.string().nullable(),
        places: z.array(
          z.object({
            secret: z.number(),
            start: z.number(),
            end: z.number(),
            before: z.object({
              start: z.number(),
              end: z.number(),
              hidden: z
                .array(z.object({ start: z.number(), end: z.number() }))
                .readonly(),
              hash: z.string(),
            }),
            size: z.number().nullable(),
          }),
        ),
      }),
    ),
    databases: z.array(z.string()),
  }),
);

export class MaskedPlacesMapper implements PersistenceMapper<
  MaskedPlacesAggregate,
  StoredMaskedPlaces
> {
  public toDomain(row: StoredMaskedPlaces): MaskedPlacesAggregate {
    return new MaskedPlacesAggregate({
      id: row.conversation_id,
      props: maskedPlaces.parse(row.places_json),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(places: MaskedPlacesAggregate): StoredMaskedPlaces {
    return {
      conversation_id: places.id,
      places_json: maskedPlaces.stringify({
        files: places.files.map(({ path, places: of }) => ({
          path,
          places: [...of],
        })),
        databases: [...places.databases],
      }),
      created_at: places.createdAt,
      updated_at: places.updatedAt,
    };
  }
}

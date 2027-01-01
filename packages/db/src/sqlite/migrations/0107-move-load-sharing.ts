import type { Kysely } from "kysely";

const UNTOUCHED_CHOICES = {
  maxBytes: null,
  atLimit: "make-room",
  removeAgentFiles: false,
  loadOnHover: true,
  defaults: { keep: {}, send: {} },
  personal: { keep: {}, send: {} },
  organisations: {},
  exceptions: [],
  customRules: [],
  pinned: [],
};

interface StoredPreference {
  value: string;
  created_at: string;
  updated_at: string;
}

interface Sharing {
  organisationId: string;
  memberId: string;
  since: string;
}

function valueOf(stored: string): unknown {
  try {
    const kept: unknown = JSON.parse(stored);
    return Reflect.get(Object(kept), "v") === 1
      ? Reflect.get(Object(kept), "value")
      : null;
  } catch {
    return null;
  }
}

function textOf(value: unknown, name: string): string | null {
  const text: unknown = Reflect.get(Object(value), name);
  return typeof text === "string" ? text : null;
}

function sharingOf(stored: string): Sharing | null {
  const value = valueOf(stored);
  const organisationId = textOf(value, "organisationId");
  const memberId = textOf(value, "memberId");
  const since = textOf(value, "since");
  return organisationId === null || memberId === null || since === null
    ? null
    : { organisationId, memberId, since };
}

function partOf(value: unknown, name: string): object {
  const part: unknown = Reflect.get(Object(value), name);
  return typeof part === "object" && part !== null ? part : {};
}

function sharingWith(choices: object, organisationId: string): object {
  const organisations = partOf(choices, "organisations");
  const chosen = partOf(organisations, organisationId);
  return {
    ...choices,
    organisations: {
      ...organisations,
      [organisationId]: {
        keep: {},
        ...chosen,
        send: { load: true, ...partOf(chosen, "send") },
      },
    },
  };
}

export async function up(db: Kysely<any>): Promise<void> {
  const read = async (name: string): Promise<StoredPreference | null> =>
    (await db
      .selectFrom("preference")
      .select(["value", "created_at", "updated_at"])
      .where("name", "=", name)
      .executeTakeFirst()) ?? null;
  const kept = await read("loadSharing");
  const sharing = kept === null ? null : sharingOf(kept.value);
  const stored = await read("deviceStorage");
  const choices = stored === null ? UNTOUCHED_CHOICES : valueOf(stored.value);
  if (
    kept !== null &&
    sharing !== null &&
    typeof choices === "object" &&
    choices !== null
  ) {
    const value = JSON.stringify({
      v: 1,
      value: sharingWith(choices, sharing.organisationId),
    });
    await db
      .insertInto("preference")
      .values({
        name: "deviceStorage",
        value,
        created_at: kept.created_at,
        updated_at: kept.updated_at,
      })
      .onConflict((conflict) => conflict.column("name").doUpdateSet({ value }))
      .execute();
    await db
      .insertInto("sending_state")
      .values({
        org_id: sharing.organisationId,
        member_id: sharing.memberId,
        kinds_json: JSON.stringify({
          v: 1,
          value: {
            load: {
              sends: true,
              rule: "choice",
              isFull: false,
              since: sharing.since,
              pastAsked: 0,
              pastSent: 0,
            },
          },
        }),
        created_at: kept.updated_at,
        updated_at: kept.updated_at,
      })
      .execute();
  }
  await db.deleteFrom("preference").where("name", "=", "loadSharing").execute();
}

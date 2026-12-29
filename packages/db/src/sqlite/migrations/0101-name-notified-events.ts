import type { Kysely } from "kysely";

const EVENTS_OF: Readonly<Record<string, readonly string[]>> = {
  notifyNeedsYou: [
    "agent-ask",
    "step-ask",
    "tool-ask",
    "automation-held",
    "budget-reached",
    "agent-signed-out",
  ],
  notifyReplyFinished: ["reply-finished"],
  notifyFlows: [
    "flow-stuck",
    "flow-failed",
    "flow-interrupted",
    "flow-finished",
  ],
  notifyComments: ["comment"],
  notifyStorage: ["storage-low"],
};

const TOGGLES = Object.keys(EVENTS_OF);

function isOff(stored: string): boolean {
  try {
    const kept: unknown = JSON.parse(stored);
    return Reflect.get(Object(kept), "value") === false;
  } catch {
    return false;
  }
}

export async function up(db: Kysely<any>): Promise<void> {
  const rows: { name: string; value: string; updated_at: string }[] = await db
    .selectFrom("preference")
    .select(["name", "value", "updated_at"])
    .where("name", "in", TOGGLES)
    .orderBy("updated_at", "desc")
    .execute();
  const off = rows.filter(({ value }) => isOff(value));
  const [last] = off;
  if (last !== undefined) {
    const value = Object.fromEntries(
      off.flatMap(({ name }) =>
        (EVENTS_OF[name] ?? []).map((event) => [event, false]),
      ),
    );
    await db
      .insertInto("preference")
      .values({
        name: "deviceNotifications",
        value: JSON.stringify({ v: 1, value }),
        created_at: last.updated_at,
        updated_at: last.updated_at,
      })
      .execute();
  }
  await db.deleteFrom("preference").where("name", "in", TOGGLES).execute();
}

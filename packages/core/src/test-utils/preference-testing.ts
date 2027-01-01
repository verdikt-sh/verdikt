import type { TestingModule } from "@nestjs/testing";
import {
  PREFERENCE_DB,
  type PreferenceDb,
} from "@repo/core/modules/preference/database/preference.tables";

export async function spoilPreference(
  module: TestingModule,
  name: string,
): Promise<void> {
  await module
    .get<symbol, PreferenceDb>(PREFERENCE_DB, { strict: false })
    .updateTable("preference")
    .set({ value: "not json" })
    .where("name", "=", name)
    .execute();
}

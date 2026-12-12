import { Module } from "@nestjs/common";

import { GetCompatibilityQueryHandler } from "~/compatibility/queries/get-compatibility/get-compatibility.query-handler";
import { StorageModule } from "~/storage/storage.module";

@Module({
  imports: [StorageModule],
  providers: [GetCompatibilityQueryHandler],
})
export class CompatibilityModule {}

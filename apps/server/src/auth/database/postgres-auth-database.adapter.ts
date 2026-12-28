import { Injectable } from "@nestjs/common";
import { DatabaseService } from "@repo/core/modules/database/database.service";

import type {
  AuthDatabaseOptions,
  AuthDatabasePort,
} from "~/auth/database/auth-database.port";

@Injectable()
export class PostgresAuthDatabaseAdapter implements AuthDatabasePort {
  public constructor(private readonly database: DatabaseService) {}

  public options(): AuthDatabaseOptions {
    return {
      database: { db: this.database.forTables<unknown>(), type: "postgres" },
    };
  }
}

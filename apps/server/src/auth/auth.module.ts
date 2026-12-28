import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { AuthService } from "~/auth/auth.service";
import { AUTH_DATABASE } from "~/auth/database/auth-database.port";
import { AuthSecretRepository } from "~/auth/database/auth-secret.repository";
import { AUTH_SECRET_REPOSITORY } from "~/auth/database/auth-secret.repository.port";
import { AUTH_DB } from "~/auth/database/auth.tables";
import { PostgresAuthDatabaseAdapter } from "~/auth/database/postgres-auth-database.adapter";
import { SignInMiddleware } from "~/auth/sign-in.middleware";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(AUTH_DB),
    { provide: AUTH_SECRET_REPOSITORY, useClass: AuthSecretRepository },
    { provide: AUTH_DATABASE, useClass: PostgresAuthDatabaseAdapter },
    AuthService,
    SignInMiddleware,
  ],
  exports: [AuthService, SignInMiddleware],
})
export class AuthModule {}

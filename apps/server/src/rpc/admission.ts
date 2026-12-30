import { ORPCError } from "@orpc/server";
import type { ResponseHeadersPluginContext } from "@orpc/server/plugins";

import { ACCESS_DENIALS, type AccessPolicy } from "~/access/access.policy";
import {
  type DeclaredProcedure,
  ProcedureDeclaration,
} from "~/access/procedure-declaration";
import { RetryLater } from "~/access/retry-later";
import type { Viewer, ViewerResolver } from "~/access/viewer";

export type AccessDecider = Pick<AccessPolicy, "decide">;

export interface MigrationGate {
  isMigrated(): boolean;
}

export type AdmissionContext = ResponseHeadersPluginContext & {
  migrations: MigrationGate;
  access: AccessDecider;
  viewers: ViewerResolver;
  headers: Headers;
};

export class Admission {
  #viewer: Promise<Viewer | null> | null = null;

  public admit(
    context: AdmissionContext,
    procedure: DeclaredProcedure,
  ): Promise<Viewer | null> {
    return this.decide(context, new ProcedureDeclaration(procedure));
  }

  private async decide(
    context: AdmissionContext,
    declaration: ProcedureDeclaration,
  ): Promise<Viewer | null> {
    if (
      !declaration.answersWhileMigrating &&
      !context.migrations.isMigrated()
    ) {
      const refusal = RetryLater.migrating();
      context.resHeaders?.set("Retry-After", RetryLater.headerOf(refusal));
      throw refusal;
    }
    const viewer: Viewer | null =
      declaration.access === "public" ? null : await this.viewerOf(context);
    const verdict = context.access.decide(declaration.access, viewer);
    if (verdict !== "allowed") {
      const { code, status, message } = ACCESS_DENIALS[verdict];
      throw new ORPCError(code, { status, message });
    }
    return viewer;
  }

  private viewerOf({
    viewers,
    headers,
  }: AdmissionContext): Promise<Viewer | null> {
    this.#viewer ??= viewers.resolveViewer(headers);
    return this.#viewer;
  }
}

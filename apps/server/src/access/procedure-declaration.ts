import {
  type AnySchema,
  type ContractProcedure,
  type ErrorMap,
  type Meta,
  validateORPCError,
} from "@orpc/contract";
import { ORPCError } from "@orpc/server";
import {
  type Access,
  type ProcedureMeta,
  REQUEST_BODY_LIMIT_BYTES,
} from "@repo/server-contract/access";
import { SERVER_ERROR_CODES } from "@repo/server-contract/errors";

export type DeclaredProcedure = ContractProcedure<
  AnySchema,
  AnySchema,
  ErrorMap,
  Meta
>;

export interface DeclaredError {
  status: number;
  message: string | null;
}

function isProcedureMeta(meta: unknown): meta is Partial<ProcedureMeta> {
  return typeof meta === "object" && meta !== null;
}

export class ProcedureDeclaration {
  public readonly access: Access | null;

  public readonly answersWhileMigrating: boolean;

  public readonly bodyLimitBytes: number;

  readonly #errorMap: ErrorMap;

  public constructor(procedure: DeclaredProcedure) {
    const { meta, errorMap } = procedure["~orpc"];
    const declared: unknown = meta;
    const { access = null, bodyLimitBytes = REQUEST_BODY_LIMIT_BYTES } =
      isProcedureMeta(declared) ? declared : {};
    this.access = access;
    this.bodyLimitBytes = bodyLimitBytes;
    this.#errorMap = errorMap;
    this.answersWhileMigrating =
      this.declaredError(SERVER_ERROR_CODES.SERVER_MIGRATING) === null;
  }

  public async asDeclared(error: unknown): Promise<unknown> {
    return error instanceof ORPCError
      ? validateORPCError(this.#errorMap, error)
      : error;
  }

  public declaredError(code: string): DeclaredError | null {
    const declared = Object.hasOwn(this.#errorMap, code)
      ? this.#errorMap[code]
      : undefined;
    if (declared === undefined) {
      return null;
    }
    return {
      status: declared.status ?? 500,
      message: declared.message ?? null,
    };
  }
}

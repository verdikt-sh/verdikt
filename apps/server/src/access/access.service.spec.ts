import { Controller, Get, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { oc } from "@orpc/contract";
import type { AccessMeta } from "@repo/server-contract/access";
import { serverContract } from "@repo/server-contract/index";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { Access } from "~/access/access.decorator";
import { AccessModule } from "~/access/access.module";
import { AccessService } from "~/access/access.service";

@Controller()
class DeclaredController {
  @Get("declared")
  @Access("public")
  public execute(): string {
    return "ok";
  }

  public helper(): string {
    return "not a route";
  }
}

@Controller()
@Access("member")
class DeclaredOnTheClassController {
  @Get("class")
  public execute(): string {
    return "ok";
  }
}

@Controller()
class UndeclaredController {
  @Get("undeclared")
  public execute(): string {
    return "ok";
  }

  public helper(): string {
    return "not a route";
  }
}

@Module({ controllers: [DeclaredController, DeclaredOnTheClassController] })
class DeclaredModule {}

@Module({ controllers: [UndeclaredController] })
class UndeclaredModule {}

async function accessService(routes: typeof DeclaredModule) {
  @Module({ imports: [AccessModule, routes] })
  class AuditedModule {}

  const context = await NestFactory.createApplicationContext(AuditedModule, {
    logger: false,
  });
  return context.get(AccessService);
}

describe("AccessService", () => {
  it("accepts the server contract and routes that each declare their access", async () => {
    const access = await accessService(DeclaredModule);

    expect(() => access.assertDeclared(serverContract)).not.toThrow();
  });

  it("refuses a procedure that declares no access", async () => {
    const access = await accessService(DeclaredModule);
    const contract = {
      notes: {
        list: oc
          .$meta<AccessMeta>({ access: null })
          .route({ method: "GET", path: "/notes" })
          .output(z.object({})),
      },
    };

    expect(() => access.assertDeclared(contract)).toThrow(
      /procedure notes\.list/,
    );
  });

  it("refuses a route that declares no access", async () => {
    const access = await accessService(UndeclaredModule);

    expect(() => access.assertDeclared(serverContract)).toThrow(
      /route UndeclaredController\.execute/,
    );
  });

  it("decides as the access policy does", async () => {
    const access = await accessService(DeclaredModule);

    expect(access.decide("member", null)).toBe("unauthorized");
    expect(access.decide(null, { permissions: [] })).toBe("forbidden");
    expect(access.decide("public", null)).toBe("allowed");
  });
});

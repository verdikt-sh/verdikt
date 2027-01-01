import type {
  DynamicModule,
  INestApplicationContext,
  InjectionToken,
} from "@nestjs/common";
import type { SecretCipher } from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import { ACCOUNT_NAME_PORT } from "@repo/core/modules/server/adapters/account-name/account-name.port";
import { FakeAccountNameAdapter } from "@repo/core/modules/server/adapters/account-name/fake-account-name.adapter";
import { DEVICE_NAME_PORT } from "@repo/core/modules/server/adapters/device-name/device-name.port";
import { FakeDeviceNameAdapter } from "@repo/core/modules/server/adapters/device-name/fake-device-name.adapter";
import { FakeServerApiAdapter } from "@repo/core/modules/server/adapters/server-api/fake-server-api.adapter";
import { FAKE_ORGANISATION_ID } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import {
  SERVER_API_PORT,
  type ServerApiPort,
  type Device,
  type ServerAnswer,
  type SessionKey,
  type SignInInput,
  type SignInRefusal,
  type SignOutDeviceRefusal,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type {
  ServerCompatibility,
  ServerIdentity,
  SignedOutOrganisation,
} from "@repo/core/modules/server/domain/server/server.types";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { ServerConnectionsService } from "@repo/core/modules/server/services/server-connections/server-connections.service";
import { ServerFeaturesService } from "@repo/core/modules/server/services/server-features/server-features.service";
import { SignedOutOrganisationsService } from "@repo/core/modules/server/services/signed-out-organisations/signed-out-organisations.service";

export const CONNECTED_ORGANISATION_ID = FAKE_ORGANISATION_ID;

export function serverApiOf(app: INestApplicationContext): ServerApiPort {
  return app.get<symbol, ServerApiPort>(SERVER_API_PORT);
}

export function signedOutOrganisationsOf(
  app: INestApplicationContext,
): Promise<SignedOutOrganisation[]> {
  return app.get(SignedOutOrganisationsService, { strict: false }).list();
}

export function costsOnServerOf(
  app: INestApplicationContext,
): RecordingServer["costs"] {
  return app.get<symbol, RecordingServer>(SERVER_API_PORT, { strict: false })
    .costs;
}

export function withoutComputerName(): {
  provide: InjectionToken;
  useValue: unknown;
}[] {
  return [
    { provide: DEVICE_NAME_PORT, useValue: new FakeDeviceNameAdapter() },
    { provide: ACCOUNT_NAME_PORT, useValue: new FakeAccountNameAdapter() },
  ];
}

export class StubCipher implements SecretCipher {
  public answers = true;
  private held: { reached: () => void; released: Promise<void> } | null = null;

  public hold(): { reached: Promise<void>; release: () => void } {
    const reached = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    this.held = { reached: reached.resolve, released: released.promise };
    return { reached: reached.promise, release: released.resolve };
  }

  public async encrypt(plain: string): Promise<string | null> {
    const held = this.held;
    if (held !== null) {
      this.held = null;
      held.reached();
      await held.released;
    }
    return this.answers ? Buffer.from(plain).toString("base64") : null;
  }

  public decrypt(cipher: string): Promise<string | null> {
    return Promise.resolve(
      this.answers ? Buffer.from(cipher, "base64").toString() : null,
    );
  }
}

type HeldAnswers = {
  compatibility: ServerCompatibility;
  me: ServerIdentity;
  listDevices: Device[];
  signOut: null;
};

export type HeldMethod = keyof HeldAnswers;

export type HeldAnswer = ServerAnswer<HeldAnswers[HeldMethod]>;

export type BusyMethod = HeldMethod | "signIn";

const BUSY = {
  ok: false,
  failure: "refused",
  reason: "busy",
  retryAfterMs: null,
} as const;

export class RecordingServer extends FakeServerApiAdapter {
  public readonly calls: string[] = [];
  public signIns: SignInInput[] = [];
  public meFails = false;
  public readonly busy = new Set<BusyMethod>();
  public signOutFails = false;
  public readonly organisations = new Map<
    string,
    { organisationId: string; organisation: string }
  >();
  public readonly revoked = new Set<string>();
  private readonly held: {
    [Method in HeldMethod]: Promise<ServerAnswer<HeldAnswers[Method]>> | null;
  } = { compatibility: null, me: null, listDevices: null, signOut: null };

  public hold<Method extends HeldMethod>(
    method: Method,
  ): (answer: ServerAnswer<HeldAnswers[Method]>) => void {
    const { promise, resolve } =
      Promise.withResolvers<ServerAnswer<HeldAnswers[Method]>>();
    const slots: {
      [Held in Method]: Promise<ServerAnswer<HeldAnswers[Held]>> | null;
    } = this.held;
    slots[method] = promise;
    return resolve;
  }

  private release<Method extends HeldMethod>(
    method: Method,
    answer: () => Promise<ServerAnswer<HeldAnswers[Method]>>,
  ): Promise<ServerAnswer<HeldAnswers[Method]>> {
    const held = this.held[method];
    if (held === null) {
      return answer();
    }
    this.held[method] = null;
    return held;
  }

  public override compatibility(
    origin: string,
  ): Promise<ServerAnswer<ServerCompatibility>> {
    this.calls.push(`compatibility ${origin}`);
    return this.release("compatibility", () =>
      this.busy.has("compatibility")
        ? Promise.resolve(BUSY)
        : super.compatibility(origin),
    );
  }

  public override signIn(
    origin: string,
    input: SignInInput,
  ): Promise<ServerAnswer<{ token: string }, SignInRefusal>> {
    this.calls.push(`signIn ${origin}`);
    this.signIns.push(input);
    return this.busy.has("signIn")
      ? Promise.resolve(BUSY)
      : super.signIn(origin, input);
  }

  public override me(
    session: SessionKey,
  ): Promise<ServerAnswer<ServerIdentity>> {
    this.calls.push("me");
    return this.release("me", () =>
      this.meFails
        ? Promise.resolve({ ok: false, failure: "unreachable" })
        : this.busy.has("me")
          ? Promise.resolve(BUSY)
          : this.identityAt(session),
    );
  }

  private async identityAt(
    session: SessionKey,
  ): Promise<ServerAnswer<ServerIdentity>> {
    if (this.revoked.has(session.origin)) {
      return { ok: false, failure: "unauthorized" };
    }
    const answer = await super.me(session);
    const organisation = this.organisations.get(session.origin);
    return answer.ok && organisation !== undefined
      ? { ok: true, value: { ...answer.value, ...organisation } }
      : answer;
  }

  public override listDevices(
    session: SessionKey,
  ): Promise<ServerAnswer<Device[]>> {
    this.calls.push("listDevices");
    return this.release("listDevices", () =>
      this.busy.has("listDevices")
        ? Promise.resolve(BUSY)
        : this.revoked.has(session.origin)
          ? Promise.resolve({ ok: false, failure: "unauthorized" } as const)
          : super.listDevices(session),
    );
  }

  public override signOutDevice(
    session: SessionKey,
    deviceId: string,
  ): Promise<ServerAnswer<null, SignOutDeviceRefusal>> {
    this.calls.push(`signOutDevice ${deviceId}`);
    return super.signOutDevice(session, deviceId);
  }

  public override signOut(session: SessionKey): Promise<ServerAnswer<null>> {
    this.calls.push(`signOut ${session.token}`);
    return this.release("signOut", () =>
      this.signOutFails
        ? Promise.reject(new Error("the server client could not be loaded"))
        : super.signOut(session),
    );
  }
}

const OPEN_CIPHER: SecretCipher = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};

export function soloServerModules(): DynamicModule[] {
  return [
    CoreSecretStoreModule.forRoot({ cipher: OPEN_CIPHER }),
    CoreServerModule.forRoot({ scriptFile: null }),
  ];
}

export function seeServerFeatures(
  app: INestApplicationContext,
  { orgId, features }: { orgId: string; features: string[] },
): void {
  app.get(ServerFeaturesService).saw(orgId, { features, release: "0.1.0" });
}

export function openServerConnection(
  app: INestApplicationContext,
  {
    orgId,
    memberId,
    features,
  }: { orgId: string; memberId: string; features: string[] },
): void {
  seeServerFeatures(app, { orgId, features });
  app.get(ServerConnectionsService).open(orgId, {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
    token: "token",
    organisationId: orgId,
    organisation: "Northwind",
    memberId,
    email: "alex@northwind.dev",
    role: "member",
    documents: null,
  });
}

import type { ClientContext } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import type { JsonifiedClient } from "@orpc/openapi-client";
import {
  type CallLimits,
  callLimits,
  type HttpLoss,
  type SendOptions,
} from "@repo/core/modules/server/adapters/server-api/call-limits.mapper";
import { notTheServer } from "@repo/core/modules/server/adapters/server-api/not-the-server.mapper";
import type { Account, Member } from "@repo/server-contract/account.contract";
import type { Compatibility } from "@repo/server-contract/compatibility.contract";
import type { Devices } from "@repo/server-contract/devices.contract";
import type { ServerContract } from "@repo/server-contract/index";
import type {
  AcceptedLink,
  InspectedLink,
  IssuedLink,
} from "@repo/server-contract/links.contract";
import type {
  DevicesSignedOut,
  MemberDirectory,
  Members,
} from "@repo/server-contract/members.contract";
import type { SignInResponse } from "@repo/server-contract/sign-in";
import type {
  PullInput,
  Pulled,
  PushInput,
  Pushed,
} from "@repo/server-contract/sync.contract";
import { z } from "zod";

export type HttpOutcome<Value> =
  | { kind: "answered"; value: Value }
  | { kind: "error"; status: number; code: string | null; data: unknown }
  | { kind: "lost"; cause: HttpLoss };

export interface HttpSessionKey {
  origin: string;
  token: string;
}

export interface HttpSignInInput {
  email: string;
  password: string;
  deviceName: string;
  appVersion: string;
}

export interface HttpAcceptAccessLinkInput {
  token: string;
  email: string | null;
  password: string;
  deviceName: string;
  appVersion: string;
  name: string | null;
}

export interface ServerHttpClientOptions {
  timeoutMs: number;
  loadClient?: (() => Promise<ServerHttpModules>) | undefined;
}

interface CallContext extends ClientContext {
  token: string | null;
  limits: CallLimits;
}

interface CallOptions {
  context: CallContext;
  signal: AbortSignal;
}

type ContractClient = JsonifiedClient<
  ContractRouterClient<ServerContract, CallContext>
>;

export interface ServerHttpModules {
  orpc: typeof import("@orpc/client");
  link: typeof import("@orpc/openapi-client/fetch");
  contract: typeof import("@repo/server-contract/index");
  compatibility: typeof import("@repo/server-contract/compatibility.contract");
  account: typeof import("@repo/server-contract/account.contract");
  devices: typeof import("@repo/server-contract/devices.contract");
  signIn: typeof import("@repo/server-contract/sign-in");
  links: typeof import("@repo/server-contract/links.contract");
  members: typeof import("@repo/server-contract/members.contract");
  sync: typeof import("@repo/server-contract/sync.contract");
  documents: typeof import("@repo/server-contract/documents.contract");
}

const doneSchema = z.object({}).transform(() => null);

const TUNNEL_ERROR_HEADER = "ngrok-error-code";

const NOT_THE_SERVER: unique symbol = Symbol("an answer not from the server");

export type Send = (
  client: ContractClient,
  options: CallOptions,
) => Promise<unknown>;

export interface Call<Value> {
  key: { origin: string; token: string | null };
  send: Send;
  schemaOf: (loaded: ServerHttpModules) => z.ZodType<Value>;
}

export interface RouteOptions extends SendOptions {
  alwaysServed?: boolean;
}

function codeOf(body: unknown): string | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const code: unknown = Reflect.get(body, "code");
  return typeof code === "string" ? code : null;
}

function loadClient(): Promise<ServerHttpModules> {
  return Promise.all([
    import("@orpc/client"),
    import("@orpc/openapi-client/fetch"),
    import("@repo/server-contract/index"),
    import("@repo/server-contract/compatibility.contract"),
    import("@repo/server-contract/account.contract"),
    import("@repo/server-contract/devices.contract"),
    import("@repo/server-contract/sign-in"),
    import("@repo/server-contract/links.contract"),
    import("@repo/server-contract/members.contract"),
    import("@repo/server-contract/sync.contract"),
    import("@repo/server-contract/documents.contract"),
  ]).then(
    ([
      orpc,
      link,
      contract,
      compatibility,
      account,
      devices,
      signIn,
      links,
      members,
      sync,
      documents,
    ]) => ({
      orpc,
      link,
      contract,
      compatibility,
      account,
      devices,
      signIn,
      links,
      members,
      sync,
      documents,
    }),
  );
}

export class ServerHttpClient {
  private loading: Promise<ServerHttpModules> | null = null;
  private readonly clients = new Map<string, ContractClient>();

  public constructor(private readonly options: ServerHttpClientOptions) {}

  public compatibility(origin: string): Promise<HttpOutcome<Compatibility>> {
    return this.call(
      {
        key: { origin, token: null },
        send: (client, options) => client.compatibility.get(undefined, options),
        schemaOf: (loaded) => loaded.compatibility.compatibilitySchema,
      },
      { alwaysServed: true },
    );
  }

  public account(key: HttpSessionKey): Promise<HttpOutcome<Account>> {
    return this.call({
      key,
      send: (client, options) => client.account.me(undefined, options),
      schemaOf: (loaded) => loaded.account.accountSchema,
    });
  }

  public renameAccount(
    key: HttpSessionKey,
    name: string,
  ): Promise<HttpOutcome<Member>> {
    return this.call({
      key,
      send: (client, options) => client.account.rename({ name }, options),
      schemaOf: (loaded) => loaded.account.memberSchema,
    });
  }

  public devices(key: HttpSessionKey): Promise<HttpOutcome<Devices>> {
    return this.call({
      key,
      send: (client, options) => client.devices.list(undefined, options),
      schemaOf: (loaded) => loaded.devices.devicesSchema,
    });
  }

  public signOutDevice(
    key: HttpSessionKey,
    deviceId: string,
  ): Promise<HttpOutcome<null>> {
    return this.call({
      key,
      send: (client, options) => client.devices.signOut({ deviceId }, options),
      schemaOf: () => doneSchema,
    });
  }

  public inspectAccessLink(
    origin: string,
    token: string,
  ): Promise<HttpOutcome<InspectedLink>> {
    return this.call({
      key: { origin, token: null },
      send: (client, options) => client.links.inspect({ token }, options),
      schemaOf: (loaded) => loaded.links.inspectedLinkSchema,
    });
  }

  public acceptAccessLink(
    origin: string,
    { email, name, ...input }: HttpAcceptAccessLinkInput,
  ): Promise<HttpOutcome<AcceptedLink>> {
    const typed = {
      ...input,
      ...(email === null ? {} : { email }),
      ...(name === null ? {} : { name }),
    };
    return this.call({
      key: { origin, token: null },
      send: (client, options) => client.links.accept(typed, options),
      schemaOf: (loaded) => loaded.links.acceptedLinkSchema,
    });
  }

  public members(key: HttpSessionKey): Promise<HttpOutcome<Members>> {
    return this.call({
      key,
      send: (client, options) => client.members.list(undefined, options),
      schemaOf: (loaded) => loaded.members.membersSchema,
    });
  }

  public memberDirectory(
    key: HttpSessionKey,
  ): Promise<HttpOutcome<MemberDirectory>> {
    return this.call({
      key,
      send: (client, options) => client.members.directory(undefined, options),
      schemaOf: (loaded) => loaded.members.memberDirectorySchema,
    });
  }

  public removeMember(
    key: HttpSessionKey,
    memberId: string,
  ): Promise<HttpOutcome<DevicesSignedOut>> {
    return this.call({
      key,
      send: (client, options) => client.members.remove({ memberId }, options),
      schemaOf: (loaded) => loaded.members.devicesSignedOutSchema,
    });
  }

  public resetMemberPassword(
    key: HttpSessionKey,
    memberId: string,
  ): Promise<HttpOutcome<DevicesSignedOut>> {
    return this.call({
      key,
      send: (client, options) =>
        client.members.resetPassword({ memberId }, options),
      schemaOf: (loaded) => loaded.members.devicesSignedOutSchema,
    });
  }

  public createInvitationLink(
    key: HttpSessionKey,
  ): Promise<HttpOutcome<IssuedLink>> {
    return this.call({
      key,
      send: (client, options) => client.links.createInvitation({}, options),
      schemaOf: (loaded) => loaded.links.issuedLinkSchema,
    });
  }

  public createResetLink(
    key: HttpSessionKey,
    memberId: string,
  ): Promise<HttpOutcome<IssuedLink>> {
    return this.call({
      key,
      send: (client, options) =>
        client.links.createReset({ memberId }, options),
      schemaOf: (loaded) => loaded.links.issuedLinkSchema,
    });
  }

  public revokeAccessLink(
    key: HttpSessionKey,
    linkId: string,
  ): Promise<HttpOutcome<null>> {
    return this.call({
      key,
      send: (client, options) => client.links.revoke({ linkId }, options),
      schemaOf: () => doneSchema,
    });
  }

  public push(
    key: HttpSessionKey,
    { signal, ...input }: PushInput & SendOptions,
  ): Promise<HttpOutcome<Pushed>> {
    return this.call(
      {
        key,
        send: (client, options) => client.sync.push(input, options),
        schemaOf: (loaded) => loaded.sync.pushOutputSchema,
      },
      { signal, sentBytes: Buffer.byteLength(JSON.stringify(input)) },
    );
  }

  public pull(
    key: HttpSessionKey,
    { signal, ...input }: PullInput & SendOptions,
  ): Promise<HttpOutcome<Pulled>> {
    return this.call(
      {
        key,
        send: (client, options) => client.sync.pull(input, options),
        schemaOf: (loaded) => loaded.sync.pullOutputSchema,
      },
      { signal },
    );
  }

  public async signIn(
    origin: string,
    input: HttpSignInInput,
  ): Promise<HttpOutcome<SignInResponse>> {
    const { signIn } = await this.load();
    const limits = callLimits(this.options.timeoutMs);
    try {
      const answered = await fetch(new URL(signIn.SIGN_IN_PATH, origin), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [signIn.DEVICE_NAME_HEADER]: encodeURIComponent(
            input.deviceName.slice(0, signIn.DEVICE_NAME_MAX_LENGTH),
          ),
          [signIn.APP_VERSION_HEADER]: input.appVersion.slice(
            0,
            signIn.APP_VERSION_MAX_LENGTH,
          ),
        },
        body: JSON.stringify({ email: input.email, password: input.password }),
        signal: limits.signal,
      });
      const response = limits.whileReading(answered);
      const body: unknown = await response.json().catch(() => null);
      if (
        notTheServer({
          status: response.status,
          alwaysServed: true,
          tunnelMarked: response.headers.get(TUNNEL_ERROR_HEADER) !== null,
          serverShaped: codeOf(body) !== null,
        })
      ) {
        return { kind: "lost", cause: "not-the-server" };
      }
      if (!response.ok) {
        return {
          kind: "error",
          status: response.status,
          code: codeOf(body),
          data: null,
        };
      }
      const parsed = signIn.signInResponseSchema.safeParse(body);
      return parsed.success
        ? { kind: "answered", value: parsed.data }
        : { kind: "lost", cause: "unreadable" };
    } catch (error) {
      return { kind: "lost", cause: limits.lossOf(error) };
    } finally {
      limits.end();
    }
  }

  public async call<Value>(
    { key, send, schemaOf }: Call<Value>,
    { alwaysServed = false, ...sending }: RouteOptions = {},
  ): Promise<HttpOutcome<Value>> {
    const loaded = await this.load();
    const limits = callLimits(this.options.timeoutMs, sending);
    try {
      const raw = await send(this.clientFor(loaded, key.origin), {
        context: { token: key.token, limits },
        signal: limits.signal,
      });
      const parsed = schemaOf(loaded).safeParse(raw);
      return parsed.success
        ? { kind: "answered", value: parsed.data }
        : { kind: "lost", cause: "unreadable" };
    } catch (error) {
      if (error instanceof loaded.orpc.ORPCError) {
        const lostOnTheWay =
          error.data === NOT_THE_SERVER ||
          notTheServer({
            status: error.status,
            alwaysServed,
            tunnelMarked: false,
            serverShaped: true,
          });
        if (lostOnTheWay) {
          return { kind: "lost", cause: "not-the-server" };
        }
        const code: unknown = error.code;
        return {
          kind: "error",
          status: error.status,
          code: typeof code === "string" ? code : null,
          data: error.data,
        };
      }
      return { kind: "lost", cause: limits.lossOf(error) };
    } finally {
      limits.end();
    }
  }

  private clientFor(loaded: ServerHttpModules, origin: string): ContractClient {
    const known = this.clients.get(origin);
    if (known !== undefined) {
      return known;
    }
    const client: ContractClient = loaded.orpc.createORPCClient(
      new loaded.link.OpenAPILink(loaded.contract.serverContract, {
        url: `${origin}${loaded.contract.SERVER_API_PREFIX}`,
        headers: ({ context }: { context: CallContext }) =>
          context.token === null
            ? {}
            : { authorization: `Bearer ${context.token}` },
        adapterInterceptors: [
          async (sending) =>
            sending.context.limits.whileReading(await sending.next()),
        ],
        customErrorResponseBodyDecoder: (body, response) =>
          notTheServer({
            status: response.status,
            alwaysServed: false,
            tunnelMarked: response.headers[TUNNEL_ERROR_HEADER] !== undefined,
            serverShaped:
              typeof body === "object" &&
              body !== null &&
              loaded.orpc.isORPCErrorJson({ status: response.status, ...body }),
          })
            ? new loaded.orpc.ORPCError("NOT_FOUND", {
                status: response.status,
                data: NOT_THE_SERVER,
              })
            : null,
      }),
    );
    this.clients.set(origin, client);
    return client;
  }

  private load(): Promise<ServerHttpModules> {
    this.loading ??= (this.options.loadClient ?? loadClient)().catch(
      (error: unknown) => {
        this.loading = null;
        throw new Error("The server client could not be loaded", {
          cause: error,
        });
      },
    );
    return this.loading;
  }
}

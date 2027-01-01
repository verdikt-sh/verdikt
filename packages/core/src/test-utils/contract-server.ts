import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { Duplex } from "node:stream";

import { OpenAPIHandler } from "@orpc/openapi/node";
import { implement, ORPCError } from "@orpc/server";
import type {
  CommonRefusal,
  ServerApiPort,
  SignInRefusal,
  SyncMutationName,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  keyOf,
  refusedAs,
  refusedOr,
  type StubContext,
  valueOf,
} from "@repo/core/test-utils/contract-server-answers";
import { conversationsRouterOf } from "@repo/core/test-utils/contract-server-conversations";
import { costsRouterOf } from "@repo/core/test-utils/contract-server-costs";
import {
  changesReadBy,
  documentsRouterOf,
} from "@repo/core/test-utils/contract-server-documents";
import { frictionsRouterOf } from "@repo/core/test-utils/contract-server-frictions";
import { insightsRoutersOf } from "@repo/core/test-utils/contract-server-insights";
import { loadRouterOf } from "@repo/core/test-utils/contract-server-load";
import { sendingRouterOf } from "@repo/core/test-utils/contract-server-sending";
import { skillUsesRoutersOf } from "@repo/core/test-utils/contract-server-skill-uses";
import { serverUpdateRouterOf } from "@repo/core/test-utils/contract-server-updates";
import { SERVER_API_PREFIX, serverContract } from "@repo/server-contract/index";
import {
  APP_VERSION_HEADER,
  DEVICE_NAME_HEADER,
  SIGN_IN_INVALID_EMAIL_CODE,
  SIGN_IN_PATH,
  SIGN_IN_REFUSED_CODE,
} from "@repo/server-contract/sign-in";
import { POKE_PATH } from "@repo/server-contract/sync-poke";
import { SYNC_MUTATION_NAMES } from "@repo/server-contract/sync.contract";
import { type WebSocket, WebSocketServer } from "ws";

const CONTRACT_SERVER_DEVICE_ID = "this-device";

const SESSION_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;

const SERVER_LINK_KINDS = {
  invitation: "invite",
  "first-admin": "first-admin",
  reset: "reset",
} as const;

const JOINED_AT = "2026-10-01T09:00:00.000Z";

const LINK_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

function issued({ id, url }: { id: string; url: string }) {
  return {
    id,
    url,
    expiresAt: new Date(Date.now() + LINK_LIFETIME_MS).toISOString(),
  };
}

const MUTATION_NAMES: readonly SyncMutationName[] =
  Object.values(SYNC_MUTATION_NAMES);

function mutationNameOf(name: string): SyncMutationName {
  const known = MUTATION_NAMES.find((candidate) => candidate === name);
  if (known === undefined) {
    throw new ORPCError("STUB.UNKNOWN_MUTATION", { status: 400 });
  }
  return known;
}

function routerOf(api: ServerApiPort) {
  const os = implement(serverContract).$context<StubContext>();
  return os.router({
    costs: costsRouterOf(api),
    sending: sendingRouterOf(api),
    compatibility: {
      get: os.compatibility.get.handler(async ({ context }) => {
        const compatibility = valueOf(await api.compatibility(context.origin));
        return {
          server: {
            version: compatibility.release,
            protocol: compatibility.protocol,
          },
          app: {
            minProtocol: compatibility.appFloor.protocol,
            minVersion: compatibility.appFloor.release,
          },
          features: compatibility.features,
        };
      }),
    },
    account: {
      me: os.account.me.handler(async ({ context }) => {
        const identity = valueOf(await api.me(keyOf(context)));
        return {
          member: {
            id: identity.memberId ?? identity.email,
            name: identity.email.split("@")[0] ?? identity.email,
            email: identity.email,
            role: identity.role,
          },
          organization: {
            ...(identity.organisationId === null
              ? {}
              : { id: identity.organisationId }),
            name: identity.organisation,
            ...(identity.documents === null
              ? {}
              : {
                  documents: {
                    keptKinds: [...identity.documents.keptKinds],
                    maxBytes: identity.documents.maxBytes,
                  },
                }),
          },
          server: { url: context.origin },
          deviceId: CONTRACT_SERVER_DEVICE_ID,
        };
      }),
      rename: os.account.rename.handler(async ({ context, input }) => {
        valueOf(await api.renameAccount(keyOf(context), input.name));
        const identity = valueOf(await api.me(keyOf(context)));
        return {
          id: identity.memberId ?? identity.email,
          name: input.name,
          email: identity.email,
          role: identity.role,
        };
      }),
    },
    devices: {
      list: os.devices.list.handler(async ({ context }) => ({
        devices: valueOf(await api.listDevices(keyOf(context))),
      })),
      signOut: os.devices.signOut.handler(
        async ({ context, input, errors }) => {
          const answer = await api.signOutDevice(
            keyOf(context),
            input.deviceId,
          );
          if (
            !answer.ok &&
            answer.failure === "refused" &&
            answer.reason === "device-gone"
          ) {
            throw errors["DEVICE.NOT_FOUND"]();
          }
          valueOf(answer);
          return {};
        },
      ),
    },
    links: {
      createInvitation: os.links.createInvitation.handler(
        async ({ context, errors }) =>
          issued(
            refusedOr(await api.createInvitationLink(keyOf(context)), {
              forbidden: errors["AUTH.FORBIDDEN"],
            }),
          ),
      ),
      createReset: os.links.createReset.handler(
        async ({ context, input, errors }) =>
          issued(
            refusedOr(
              await api.createResetLink(keyOf(context), input.memberId),
              {
                forbidden: errors["MEMBER.PROTECTED"],
                "member-gone": errors["MEMBER.NOT_FOUND"],
              },
            ),
          ),
      ),
      revoke: os.links.revoke.handler(async ({ context, input, errors }) => {
        refusedOr(await api.revokeAccessLink(keyOf(context), input.linkId), {
          forbidden: errors["AUTH.FORBIDDEN"],
          "link-unknown": errors["LINK.NOT_FOUND"],
        });
        return {};
      }),
      inspect: os.links.inspect.handler(async ({ context, input, errors }) => {
        const answer = await api.inspectAccessLink(context.origin, input.token);
        if (refusedAs(answer, "link-unknown")) {
          throw errors["LINK.NOT_FOUND"]();
        }
        const link = valueOf(answer);
        return {
          kind: SERVER_LINK_KINDS[link.kind],
          state: link.state,
          organization: { name: link.organisation },
          server: { url: context.origin },
          invitedBy: link.invitedBy,
          email: link.email,
          ...(link.sendRules === null ? {} : { sendRules: link.sendRules }),
        };
      }),
      accept: os.links.accept.handler(async ({ context, input, errors }) => {
        const { name, ...typed } = input;
        const answer = await api.acceptAccessLink(context.origin, {
          ...typed,
          email: input.email ?? null,
          name: name ?? null,
        });
        if (!answer.ok && answer.failure === "refused") {
          const refusals = {
            "link-used": errors["LINK.USED"],
            "link-expired": errors["LINK.EXPIRED"],
            "link-unknown": errors["LINK.NOT_FOUND"],
            "email-taken": errors["MEMBER.EMAIL_TAKEN"],
            "email-required": errors["MEMBER.EMAIL_REQUIRED"],
          };
          if (answer.reason !== "busy") {
            throw refusals[answer.reason]();
          }
        }
        const email = input.email ?? "joined@northwind.dev";
        return {
          sessionToken: valueOf(answer).token,
          expiresAt: new Date(Date.now() + SESSION_LIFETIME_MS).toISOString(),
          member: {
            id: email,
            name: email.split("@")[0] ?? email,
            email,
            role: "member",
          },
        };
      }),
    },
    members: {
      list: os.members.list.handler(async ({ context, errors }) => ({
        members: refusedOr(await api.listMembers(keyOf(context)), {
          forbidden: errors["AUTH.FORBIDDEN"],
        }).map((member) => ({ ...member, joinedAt: JOINED_AT })),
      })),
      directory: os.members.directory.handler(async ({ context }) => ({
        members: valueOf(await api.listMemberDirectory(keyOf(context))),
      })),
      remove: os.members.remove.handler(async ({ context, input, errors }) =>
        refusedOr(await api.removeMember(keyOf(context), input.memberId), {
          forbidden: errors["MEMBER.PROTECTED"],
          "member-gone": errors["MEMBER.NOT_FOUND"],
        }),
      ),
      resetPassword: os.members.resetPassword.handler(
        async ({ context, input, errors }) =>
          refusedOr(
            await api.resetMemberPassword(keyOf(context), input.memberId),
            {
              forbidden: errors["MEMBER.PROTECTED"],
              "member-gone": errors["MEMBER.NOT_FOUND"],
            },
          ),
      ),
    },
    sync: {
      push: os.sync.push.handler(async ({ context, input, errors }) => {
        const pushed = valueOf(
          await api.pushMutations(keyOf(context), {
            clientId: input.clientId,
            mutations: input.mutations.map(({ id, name, args }) => ({
              id,
              name: mutationNameOf(name),
              args,
            })),
          }),
        );
        if (pushed.kind === "out-of-order") {
          throw errors["SYNC.MUTATION_OUT_OF_ORDER"]({
            data: { lastMutationId: pushed.lastMutationId },
          });
        }
        return {
          results: pushed.results.map(({ id, outcome, code }) => ({
            id,
            status: outcome,
            code,
          })),
          lastMutationId: pushed.lastMutationId,
          reached: pushed.reached,
        };
      }),
      pull: os.sync.pull.handler(async ({ context, input }) => {
        const pulled = valueOf(await api.pullChanges(keyOf(context), input));
        return {
          ...pulled,
          changes: changesReadBy(input.kinds, pulled.changes),
        };
      }),
    },
    documents: documentsRouterOf(api),
    conversations: conversationsRouterOf(api),
    load: loadRouterOf(api),
    ...skillUsesRoutersOf(api),
    frictions: frictionsRouterOf(api),
    ...insightsRoutersOf(api),
    serverUpdate: serverUpdateRouterOf(api),
  });
}

function bodyOf(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  return new Promise((resolve) => {
    request.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        resolve(null);
      }
    });
  });
}

function send(
  response: ServerResponse,
  { status, body }: { status: number; body: unknown },
): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

function textField(body: unknown, name: string): string {
  const value: unknown =
    typeof body === "object" && body !== null ? Reflect.get(body, name) : null;
  return typeof value === "string" ? value : "";
}

function headerOf(request: IncomingMessage, name: string): string {
  const value = request.headers[name];
  return typeof value === "string" ? value : "";
}

interface SignInExchange {
  api: ServerApiPort;
  origin: string;
  request: IncomingMessage;
  response: ServerResponse;
}

const SIGN_IN_REFUSAL_ANSWERS: Record<
  SignInRefusal | CommonRefusal,
  { status: number; body: unknown }
> = {
  busy: { status: 429, body: { message: "Too many requests" } },
  credentials: {
    status: 401,
    body: { code: SIGN_IN_REFUSED_CODE, message: "Invalid email or password" },
  },
  "email-invalid": {
    status: 400,
    body: { code: SIGN_IN_INVALID_EMAIL_CODE, message: "Invalid email" },
  },
  "bad-request": {
    status: 400,
    body: { code: "VALIDATION_ERROR", message: "Invalid body" },
  },
};

async function signIn({
  api,
  origin,
  request,
  response,
}: SignInExchange): Promise<void> {
  const body = await bodyOf(request);
  const answer = await api.signIn(origin, {
    email: textField(body, "email"),
    password: textField(body, "password"),
    deviceName: decodeURIComponent(headerOf(request, DEVICE_NAME_HEADER)),
    appVersion: headerOf(request, APP_VERSION_HEADER),
  });
  if (answer.ok) {
    send(response, {
      status: 200,
      body: {
        token: answer.value.token,
        user: { id: "member", name: "member", email: textField(body, "email") },
      },
    });
  } else if (answer.failure === "refused") {
    send(response, SIGN_IN_REFUSAL_ANSWERS[answer.reason]);
  } else {
    send(response, {
      status: 503,
      body: { code: "SERVER.MIGRATING", status: 503 },
    });
  }
}

function relayPokes({
  api,
  origin,
  request,
  socket,
}: {
  api: ServerApiPort;
  origin: string;
  request: IncomingMessage;
  socket: Duplex;
}): void {
  const sockets = new WebSocketServer({ noServer: true });
  const token = headerOf(request, "authorization").replace(/^Bearer /u, "");
  const opened: { socket: WebSocket | null } = { socket: null };
  const watch = api.watchPokes(
    { origin, token },
    {
      poke: (seq) => {
        if (opened.socket !== null) {
          opened.socket.send(JSON.stringify({ seq }));
          return;
        }
        sockets.handleUpgrade(request, socket, Buffer.alloc(0), (open) => {
          opened.socket = open;
          open.on("close", () => {
            watch.close();
          });
          open.send(JSON.stringify({ seq }));
        });
      },
      closed: (why) => {
        if (opened.socket !== null) {
          opened.socket.close(why === "signed-out" ? 4401 : 1011);
          return;
        }
        const status = why === "signed-out" ? 401 : 503;
        socket.end(`HTTP/1.1 ${String(status)} Refused\r\n\r\n`);
      },
    },
  );
}

export interface ContractServer {
  origin: string;
  close(): Promise<void>;
}

export async function startContractServer(
  api: ServerApiPort,
): Promise<ContractServer> {
  const handler = new OpenAPIHandler(routerOf(api));
  const address = { origin: "" };
  const server: Server = createServer((request, response) => {
    void (async () => {
      if (request.method === "POST" && request.url === SIGN_IN_PATH) {
        await signIn({ api, origin: address.origin, request, response });
        return;
      }
      const authorization = headerOf(request, "authorization");
      const { matched } = await handler.handle(request, response, {
        prefix: SERVER_API_PREFIX,
        context: {
          origin: address.origin,
          token: authorization.startsWith("Bearer ")
            ? authorization.slice("Bearer ".length)
            : null,
        },
      });
      if (!matched) {
        send(response, { status: 404, body: { code: "NOT_FOUND" } });
      }
    })();
  });
  const upgraded = new Set<Duplex>();
  server.on("upgrade", (request: IncomingMessage, socket: Duplex) => {
    upgraded.add(socket);
    if (request.url !== `${SERVER_API_PREFIX}${POKE_PATH}`) {
      socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
      return;
    }
    relayPokes({ api, origin: address.origin, request, socket });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const bound = server.address();
  const port = typeof bound === "object" && bound !== null ? bound.port : 0;
  address.origin = `http://127.0.0.1:${String(port)}`;
  return {
    origin: address.origin,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        upgraded.forEach((socket) => socket.destroy());
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

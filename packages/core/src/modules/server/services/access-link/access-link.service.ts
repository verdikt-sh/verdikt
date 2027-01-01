import { Inject, Injectable } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { SecretStoreService } from "@repo/core/modules/secret-store/secret-store.service";
import {
  ACCOUNT_NAME_PORT,
  type AccountNamePort,
} from "@repo/core/modules/server/adapters/account-name/account-name.port";
import {
  DEVICE_NAME_PORT,
  type DeviceNamePort,
} from "@repo/core/modules/server/adapters/device-name/device-name.port";
import {
  type AcceptAccessLinkRefusal,
  type InspectAccessLinkRefusal,
  type InspectedAccessLink,
  SERVER_API_PORT,
  type ServerApiPort,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerOriginVO } from "@repo/core/modules/server/domain/server-origin/server-origin.vo";
import {
  ServerAccessLinkSpentException,
  ServerEmailInvalidException,
  ServerEmailRequiredException,
  ServerEmailTakenException,
  ServerKeychainUnavailableException,
  ServerSignInRefusedException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import type {
  AccessLink,
  AccessLinkKind,
  AccessLinkPassword,
  AccessLinkState,
  AccessLinkTarget,
  Joined,
  OpenedAccessLink,
} from "@repo/core/modules/server/services/access-link/access-link.types";
import { CONVERSATIONS_FEATURE } from "@repo/server-contract/protocol";
import { SEND_KINDS } from "@repo/server-contract/send-rule";

interface Pending {
  opened: OpenedAccessLink;
  origin: string | null;
  host: string;
  inspected: AccessLink | null;
  inspecting: Promise<AccessLink> | null;
}

function namedRules(
  rules: InspectedAccessLink["sendRules"],
): AccessLink["sendRules"] {
  if (rules === null) {
    return null;
  }
  return SEND_KINDS.flatMap((kind) => {
    const named = rules.find((entry) => entry.kind === kind);
    return named === undefined ? [] : [{ kind, rule: named.rule }];
  });
}

interface Acceptance {
  pending: Pending;
  origin: string;
  link: AccessLink;
  answer: AccessLinkPassword;
}

function addressOf(server: string): ServerOriginVO | null {
  try {
    return ServerOriginVO.parse(server);
  } catch {
    return null;
  }
}

function openedKindOf({ kind }: OpenedAccessLink): AccessLinkKind {
  return kind === "reset" ? "reset" : "invitation";
}

@Injectable()
export class AccessLinkService {
  private pending: Pending | null = null;

  #suggestedName: Promise<string | null> | null = null;

  public constructor(
    @Inject(SERVER_API_PORT) private readonly api: ServerApiPort,
    @Inject(DEVICE_NAME_PORT) private readonly deviceNames: DeviceNamePort,
    @Inject(ACCOUNT_NAME_PORT) private readonly accountNames: AccountNamePort,
    private readonly server: ServerService,
    private readonly secrets: SecretStoreService,
    private readonly config: CoreConfigService,
  ) {}

  public open(opened: OpenedAccessLink): AccessLinkTarget {
    const address = addressOf(opened.server);
    this.pending = {
      opened,
      origin: address?.origin ?? null,
      host: address?.host ?? opened.server,
      inspected: null,
      inspecting: null,
    };
    return { kind: openedKindOf(opened), host: this.pending.host };
  }

  public current(): Promise<AccessLink | null> {
    const pending = this.pending;
    if (pending === null) {
      return Promise.resolve(null);
    }
    if (pending.inspected !== null) {
      return Promise.resolve(pending.inspected);
    }
    const origin = pending.origin;
    if (origin === null) {
      pending.inspected = this.settled(pending, "unknown");
      return Promise.resolve(pending.inspected);
    }
    pending.inspecting ??= this.inspect(pending, origin).finally(() => {
      pending.inspecting = null;
    });
    return pending.inspecting;
  }

  public async accept(answer: AccessLinkPassword): Promise<Joined> {
    const pending = this.pending;
    const link = await this.current();
    const origin = pending?.origin ?? null;
    if (pending === null || origin === null || link?.state !== "valid") {
      throw new ServerAccessLinkSpentException("No access link can be used");
    }
    if (!(await this.secrets.canKeep())) {
      throw new ServerKeychainUnavailableException(
        "The keychain cannot keep a session",
      );
    }
    return this.exchange({ pending, origin, link, answer });
  }

  public suggestedName(): Promise<string | null> {
    this.#suggestedName ??= this.accountNames.read();
    return this.#suggestedName;
  }

  public dismiss(): void {
    this.pending = null;
  }

  private async inspect(pending: Pending, origin: string): Promise<AccessLink> {
    const found = await this.server.callAt<
      InspectedAccessLink | null,
      InspectAccessLinkRefusal
    >({
      origin,
      send: (at) => this.api.inspectAccessLink(at, pending.opened.token),
      refusals: { "link-unknown": () => ({ value: null }) },
    });
    const inspected: AccessLink =
      found === null
        ? this.settled(pending, "unknown")
        : {
            ...found,
            host: pending.host,
            origin,
            copiesConversations: this.server.offersAt(
              origin,
              CONVERSATIONS_FEATURE,
            ),
            sendRules: namedRules(found.sendRules),
          };
    pending.inspected = inspected;
    return inspected;
  }

  private async exchange(acceptance: Acceptance): Promise<Joined> {
    const { pending, origin, answer } = acceptance;
    const accepted = await this.server.callAt<
      { token: string } | null,
      AcceptAccessLinkRefusal
    >({
      origin,
      send: async (at) =>
        this.api.acceptAccessLink(at, {
          token: pending.opened.token,
          email: answer.email,
          password: answer.password,
          name: answer.name ?? null,
          deviceName: await this.deviceNames.read(),
          appVersion: this.config.getAppVersion(),
        }),
      refusals: {
        "email-taken": () =>
          new ServerEmailTakenException("The email already has an account"),
        "email-required": () =>
          new ServerEmailRequiredException("The link needs an email"),
        "link-used": () => ({ value: null }),
        "link-expired": () => this.spent(pending, "expired"),
        "link-unknown": () => this.spent(pending, "unknown"),
      },
    });
    if (accepted === null) {
      return this.signInInstead(acceptance);
    }
    const joined = await this.server.adopt({ origin, token: accepted.token });
    this.forget(pending);
    return joined;
  }

  private async signInInstead({
    pending,
    origin,
    link,
    answer,
  }: Acceptance): Promise<Joined> {
    const email = answer.email ?? link.email;
    if (email === null) {
      throw this.spent(pending, "used");
    }
    const joined = await this.server
      .connect({ server: origin, email, password: answer.password })
      .catch((error: unknown) => {
        throw error instanceof ServerSignInRefusedException ||
          error instanceof ServerEmailInvalidException
          ? this.spent(pending, "used")
          : error;
      });
    this.forget(pending);
    return joined;
  }

  private spent(
    pending: Pending,
    state: AccessLinkState,
  ): ServerAccessLinkSpentException {
    pending.inspected = this.settled(pending, state);
    return new ServerAccessLinkSpentException("The access link was spent");
  }

  private settled(pending: Pending, state: AccessLinkState): AccessLink {
    return {
      kind: pending.inspected?.kind ?? openedKindOf(pending.opened),
      state,
      organisation: pending.inspected?.organisation ?? null,
      host: pending.host,
      origin: pending.origin,
      invitedBy: null,
      email: null,
      copiesConversations: false,
      sendRules: null,
    };
  }

  private forget(pending: Pending): void {
    if (this.pending === pending) {
      this.pending = null;
    }
  }
}

import { FakeAccessLinks } from "@repo/core/modules/server/adapters/server-api/fake-access-links.fixture";
import { FakeAccounts } from "@repo/core/modules/server/adapters/server-api/fake-accounts.fixture";
import { FakeConversationCopies } from "@repo/core/modules/server/adapters/server-api/fake-conversation-copies.fixture";
import { FakeConversationShelf } from "@repo/core/modules/server/adapters/server-api/fake-conversation-shelf.fixture";
import { FakeCostShelf } from "@repo/core/modules/server/adapters/server-api/fake-cost-shelf.fixture";
import { FakeDocumentShelf } from "@repo/core/modules/server/adapters/server-api/fake-document-shelf.fixture";
import { FakeFrictionShelf } from "@repo/core/modules/server/adapters/server-api/fake-friction-shelf.fixture";
import { FakeInsightsShelf } from "@repo/core/modules/server/adapters/server-api/fake-insights-shelf.fixture";
import { FakeLoadShelf } from "@repo/core/modules/server/adapters/server-api/fake-load-shelf.fixture";
import { FakeMemberDirectory } from "@repo/core/modules/server/adapters/server-api/fake-member-directory.fixture";
import { FakeMutationLedger } from "@repo/core/modules/server/adapters/server-api/fake-mutation-ledger.fixture";
import {
  BUSY,
  type Denied,
  FORBIDDEN,
  LINK_UNKNOWN,
  MEMBER_GONE,
  refused,
  UNAUTHORIZED,
  type Unanswered,
  UNREACHABLE,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import {
  currentDeviceOf,
  type FakeServerScript,
  identityOf,
  memberIdOf,
  readFakeServerScript,
  readToken,
  sessionTokenOf,
  signInRefusalOf,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type {
  Account,
  Aimed,
  Granted,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import { FakeServerUpdates } from "@repo/core/modules/server/adapters/server-api/fake-server-updates.fixture";
import { FakeSkillUseShelf } from "@repo/core/modules/server/adapters/server-api/fake-skill-use-shelf.fixture";
import type {
  AcceptAccessLinkInput,
  AcceptAccessLinkRefusal,
  Device,
  DevicesSignedOut,
  ConversationChunkUpload,
  DeleteConversationCopiesRefusal,
  DirectoryMember,
  DocumentContent,
  ForbiddenRefusal,
  FrictionsStored,
  FrictionUpload,
  InspectedAccessLink,
  InspectAccessLinkRefusal,
  IssuedAccessLink,
  Member,
  MemberRefusal,
  PokeListener,
  PokeWatch,
  PullResult,
  PullWindowInput,
  PushAnswer,
  PushBatch,
  PutConversationChunkRefusal,
  PutDocumentRefusal,
  PutFrictionsRefusal,
  ReadDocumentRefusal,
  RevokeAccessLinkRefusal,
  ServerAnswer,
  ServerApiPort,
  ServerDocument,
  SessionKey,
  SignInInput,
  SignInRefusal,
  SignOutDeviceRefusal,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { DocumentUpload } from "@repo/core/modules/server/domain/server/server-call.types";
import type {
  ServerCompatibility,
  ServerIdentity,
} from "@repo/core/modules/server/domain/server/server.types";

export class FakeServerApiAdapter implements ServerApiPort {
  private readonly signedOutDevices = new Set<string>();
  private readonly accounts = new FakeAccounts();
  private readonly members = new FakeMemberDirectory();
  private readonly links = new FakeAccessLinks();
  private readonly ledger = new FakeMutationLedger((orgId, hash) =>
    this.shelf.has(orgId, hash),
  );
  private readonly shelf = new FakeDocumentShelf((orgId) =>
    this.ledger.rowsOf(orgId, "document"),
  );
  public readonly conversations = new FakeConversationShelf();
  private readonly frictions = new FakeFrictionShelf();
  public readonly costs = new FakeCostShelf(
    (key) => this.member(key),
    this.ledger,
  );
  public readonly load = new FakeLoadShelf((key) => this.member(key));
  public readonly skillUses = new FakeSkillUseShelf((key) => this.member(key));
  public readonly conversationCopies = new FakeConversationCopies(
    this.conversations,
    (key) => this.member(key),
  );
  public readonly updates = new FakeServerUpdates((key) => this.actor(key));
  public readonly insights = new FakeInsightsShelf({
    actor: (key) => this.actor(key),
    member: (key) => this.member(key),
  });

  public constructor(private readonly scriptFile: string | null) {}

  public async compatibility(
    _origin: string,
  ): Promise<ServerAnswer<ServerCompatibility>> {
    const script = await this.script();
    if ("failure" in script) {
      return script;
    }
    const { release, protocol, appFloor, features } = script;
    return { ok: true, value: { release, protocol, appFloor, features } };
  }

  public async signIn(
    _origin: string,
    input: SignInInput,
  ): Promise<ServerAnswer<{ token: string }, SignInRefusal>> {
    const script = await this.script();
    if ("failure" in script) {
      return script === BUSY ? { ...BUSY, retryAfterMs: null } : script;
    }
    const isTheirs = (one: Account) =>
      one.email === input.email && one.password === input.password;
    const account = this.accounts.of(script).find(isTheirs) ?? null;
    return account === null
      ? refused(signInRefusalOf(input.email))
      : { ok: true, value: { token: sessionTokenOf(account.email, input) } };
  }

  public async me(session: SessionKey): Promise<ServerAnswer<ServerIdentity>> {
    return this.asMember(session, ({ script, account }) => ({
      ok: true,
      value: identityOf(script, account),
    }));
  }

  public async renameAccount(
    session: SessionKey,
    name: string,
  ): Promise<ServerAnswer<null>> {
    return this.asMember(session, ({ script, account }) => {
      const member = script.members.find(
        ({ email }) => email === account.email,
      );
      if (member !== undefined) this.members.rename(member, name);
      return { ok: true, value: null };
    });
  }

  public async listDevices(
    session: SessionKey,
  ): Promise<ServerAnswer<Device[]>> {
    const granted = await this.member(session);
    const token = readToken(session.token);
    if ("failure" in granted || token === null) {
      return "failure" in granted ? granted : UNAUTHORIZED;
    }
    const others = granted.script.devices
      .filter(({ id }) => !this.signedOutDevices.has(id))
      .map((device) => ({ ...device, current: false }));
    return { ok: true, value: [currentDeviceOf(token), ...others] };
  }

  public async signOutDevice(
    session: SessionKey,
    deviceId: string,
  ): Promise<ServerAnswer<null, SignOutDeviceRefusal>> {
    return this.asMember(session, ({ script }) => {
      if (
        this.signedOutDevices.has(deviceId) ||
        !script.devices.some(({ id }) => id === deviceId)
      ) {
        return refused("device-gone");
      }
      this.signedOutDevices.add(deviceId);
      return { ok: true, value: null };
    });
  }

  public async signOut(_session: SessionKey): Promise<ServerAnswer<null>> {
    const script = await this.script();
    return "failure" in script ? script : { ok: true, value: null };
  }

  public async inspectAccessLink(
    _origin: string,
    token: string,
  ): Promise<ServerAnswer<InspectedAccessLink, InspectAccessLinkRefusal>> {
    const script = await this.script();
    if ("failure" in script) {
      return script;
    }
    return this.links.inspect(script, token);
  }

  public async acceptAccessLink(
    _origin: string,
    input: AcceptAccessLinkInput,
  ): Promise<ServerAnswer<{ token: string }, AcceptAccessLinkRefusal>> {
    const script = await this.script();
    if ("failure" in script) {
      return script;
    }
    const link = this.links
      .linksOf(script)
      .find(({ token }) => token === input.token);
    if (link === undefined) {
      return LINK_UNKNOWN;
    }
    const state = this.links.stateOf(link);
    if (state !== "valid") {
      return refused(state === "used" ? "link-used" : "link-expired");
    }
    const answer =
      link.kind === "reset"
        ? this.accounts.reset({ script, link, input })
        : this.accounts.join({ script, link, input });
    if (answer.ok) {
      this.links.spend(link.token);
    }
    return answer;
  }

  public async listMembers(
    session: SessionKey,
  ): Promise<ServerAnswer<Member[], ForbiddenRefusal>> {
    const actor = await this.actor(session);
    if ("failure" in actor) {
      return actor;
    }
    return { ok: true, value: this.members.listed(actor.script.members) };
  }

  public async listMemberDirectory(
    session: SessionKey,
  ): Promise<ServerAnswer<DirectoryMember[]>> {
    return this.asMember(session, ({ script }) => ({
      ok: true,
      value: this.members.directory(script.members),
    }));
  }

  public async removeMember(
    session: SessionKey,
    memberId: string,
  ): Promise<ServerAnswer<DevicesSignedOut, MemberRefusal>> {
    const target = await this.target(session, memberId);
    return this.signOutMember(target, "removed");
  }

  public async resetMemberPassword(
    session: SessionKey,
    memberId: string,
  ): Promise<ServerAnswer<DevicesSignedOut, MemberRefusal>> {
    const target = await this.target(session, memberId);
    return this.signOutMember(target, "reset");
  }

  public async createInvitationLink(
    session: SessionKey,
  ): Promise<ServerAnswer<IssuedAccessLink, ForbiddenRefusal>> {
    const actor = await this.actor(session);
    if ("failure" in actor) {
      return actor;
    }
    return this.links.issue(session, {
      token: actor.script.issues.invitation,
      kind: "invitation",
      state: "valid",
      invitedBy: this.nameOf(actor),
      email: null,
    });
  }

  public async createResetLink(
    session: SessionKey,
    memberId: string,
  ): Promise<ServerAnswer<IssuedAccessLink, MemberRefusal>> {
    const target = await this.target(session, memberId);
    if ("failure" in target) {
      return target;
    }
    return this.links.issue(session, {
      token: target.script.issues.reset,
      kind: "reset",
      state: "valid",
      invitedBy: this.nameOf(target),
      email: target.member.email,
    });
  }

  public async revokeAccessLink(
    session: SessionKey,
    linkId: string,
  ): Promise<ServerAnswer<null, RevokeAccessLinkRefusal>> {
    const actor = await this.actor(session);
    if ("failure" in actor) {
      return actor;
    }
    return this.links.revoke(linkId) ? { ok: true, value: null } : LINK_UNKNOWN;
  }

  public async pushMutations(
    session: SessionKey,
    batch: PushBatch,
  ): Promise<ServerAnswer<PushAnswer>> {
    return this.asMember(session, ({ script, account }) => ({
      ok: true,
      value: this.ledger.push({
        orgId: script.organisationId,
        owner: memberIdOf(account.email),
        batch,
      }),
    }));
  }

  public async pullChanges(
    session: SessionKey,
    window: PullWindowInput,
  ): Promise<ServerAnswer<PullResult>> {
    return this.asMember(session, ({ script }) => ({
      ok: true,
      value: {
        ...this.ledger.pull(script.organisationId, window),
        directory: this.members.directoryNumber,
        storage: script.insights.storageNumber,
      },
    }));
  }

  public watchPokes(session: SessionKey, listener: PokeListener): PokeWatch {
    return this.ledger.watch(
      this.member(session).then((granted) =>
        "failure" in granted
          ? { refused: granted.failure === "unauthorized" }
          : { orgId: granted.script.organisationId },
      ),
      listener,
    );
  }

  public async putDocument(
    session: SessionKey,
    upload: DocumentUpload,
  ): Promise<ServerAnswer<null, PutDocumentRefusal>> {
    return this.asMember(session, ({ script }) =>
      this.shelf.put({
        orgId: script.organisationId,
        upload,
        settings: script.documents,
      }),
    );
  }

  public async listDocuments(
    session: SessionKey,
    taskId: string,
  ): Promise<ServerAnswer<ServerDocument[]>> {
    return this.asMember(session, ({ script }) => ({
      ok: true,
      value: this.shelf.list(script.organisationId, taskId),
    }));
  }

  public async readDocument(
    session: SessionKey,
    id: string,
  ): Promise<ServerAnswer<DocumentContent, ReadDocumentRefusal>> {
    return this.asMember(session, ({ script }) =>
      this.shelf.read(script.organisationId, id),
    );
  }

  public async putConversationChunk(
    session: SessionKey,
    chunk: ConversationChunkUpload,
  ): Promise<ServerAnswer<null, PutConversationChunkRefusal>> {
    return this.asMember(session, (granted) =>
      this.conversations.put(granted, chunk),
    );
  }

  public async deleteConversationCopies(
    session: SessionKey,
    taskId: string,
  ): Promise<ServerAnswer<null, DeleteConversationCopiesRefusal>> {
    return this.asMember(session, (granted) => {
      this.conversations.deleteOf(granted, taskId);
      return { ok: true, value: null };
    });
  }

  public async putFrictions(
    session: SessionKey,
    frictions: readonly FrictionUpload[],
  ): Promise<ServerAnswer<FrictionsStored, PutFrictionsRefusal>> {
    return this.asMember(session, (granted) =>
      this.frictions.put(granted, frictions),
    );
  }

  private async asMember<Value, Refusal extends string>(
    session: SessionKey,
    answer: (
      granted: Granted,
    ) => ServerAnswer<Value, Refusal> | Promise<ServerAnswer<Value, Refusal>>,
  ): Promise<ServerAnswer<Value, Refusal>> {
    const granted = await this.member(session);
    return "failure" in granted ? granted : await answer(granted);
  }

  protected async member(
    session: SessionKey,
  ): Promise<Granted | Unanswered | typeof UNAUTHORIZED> {
    const script = await this.script();
    if ("failure" in script) {
      return script;
    }
    const account = this.accountOf(script, session);
    return account === null ? UNAUTHORIZED : { script, account };
  }

  private async actor(session: SessionKey): Promise<Granted | Denied> {
    const granted = await this.member(session);
    if ("failure" in granted) {
      return granted;
    }
    return granted.account.role === "member" ? FORBIDDEN : granted;
  }

  private async target(
    session: SessionKey,
    memberId: string,
  ): Promise<Aimed | Denied | typeof MEMBER_GONE> {
    const actor = await this.actor(session);
    if ("failure" in actor) {
      return actor;
    }
    const member =
      actor.script.members.find(
        ({ id }) => id === memberId && !this.members.isRemoved(id),
      ) ?? null;
    if (member === null) {
      return MEMBER_GONE;
    }
    return member.email === actor.account.email || member.role === "owner"
      ? FORBIDDEN
      : { ...actor, member };
  }

  private signOutMember(
    target: Aimed | Denied | typeof MEMBER_GONE,
    why: "removed" | "reset",
  ): ServerAnswer<DevicesSignedOut, MemberRefusal> {
    return "failure" in target
      ? target
      : { ok: true, value: this.members.signOut(target.member, why) };
  }

  private nameOf({ script, account }: Granted): string | null {
    const member = script.members.find(({ email }) => email === account.email);
    return member === undefined ? null : this.members.nameOf(member);
  }

  private accountOf(
    script: FakeServerScript,
    session: SessionKey,
  ): Account | null {
    const token = readToken(session.token);
    if (
      token === null ||
      script.session === "revoked" ||
      script.members.some(
        ({ id, email }) => email === token.email && this.members.isRemoved(id),
      )
    ) {
      return null;
    }
    const accounts = this.accounts.of(script);
    return accounts.find(({ email }) => email === token.email) ?? null;
  }

  private async script(): Promise<FakeServerScript | Unanswered> {
    const script = await readFakeServerScript(this.scriptFile);
    if (script?.answers === "ok") {
      return script;
    }
    return script?.answers === "busy" ? BUSY : UNREACHABLE;
  }
}

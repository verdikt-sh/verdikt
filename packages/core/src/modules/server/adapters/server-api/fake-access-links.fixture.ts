import { LINK_UNKNOWN } from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import type { FakeServerScript } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type {
  IssuedLink,
  ScriptedAccessLink,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type {
  InspectAccessLinkRefusal,
  InspectedAccessLink,
  IssuedAccessLink,
  ServerAnswer,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { SEND_RULES_FEATURE } from "@repo/server-contract/protocol";
import { SEND_KINDS, sendRuleOf } from "@repo/server-contract/send-rule";

export class FakeAccessLinks {
  private readonly spent = new Set<string>();
  private readonly issued: IssuedLink[] = [];

  public issue(
    session: SessionKey,
    link: ScriptedAccessLink,
  ): ServerAnswer<IssuedAccessLink> {
    const kin = this.issued.filter(({ kind }) => kind === link.kind).length;
    const token = kin === 0 ? link.token : `${link.token}-${String(kin)}`;
    const id = `${link.kind}-${String(this.issued.length + 1)}`;
    this.issued.push({ ...link, id, token });
    const path = link.kind === "reset" ? "reset" : "invite";
    return {
      ok: true,
      value: { id, url: `${session.origin}/${path}/${token}` },
    };
  }

  public inspect(
    script: FakeServerScript,
    token: string,
  ): ServerAnswer<InspectedAccessLink, InspectAccessLinkRefusal> {
    const link = this.linksOf(script).find((known) => known.token === token);
    if (link === undefined) {
      return LINK_UNKNOWN;
    }
    const state = this.stateOf(link);
    return {
      ok: true,
      value: {
        kind: link.kind,
        state,
        organisation: script.organisation,
        invitedBy: state === "valid" ? link.invitedBy : null,
        email: state === "valid" ? link.email : null,
        sendRules: script.features.includes(SEND_RULES_FEATURE)
          ? SEND_KINDS.map((kind) => ({
              kind,
              rule: sendRuleOf(kind, script.sending.rules),
            }))
          : null,
      },
    };
  }

  public linksOf(script: FakeServerScript): ScriptedAccessLink[] {
    return [...script.links, ...this.issued];
  }

  public stateOf(link: ScriptedAccessLink): ScriptedAccessLink["state"] {
    return this.spent.has(link.token) ? "used" : link.state;
  }

  public spend(token: string): void {
    this.spent.add(token);
  }

  public revoke(linkId: string): boolean {
    const link = this.issued.find(({ id }) => id === linkId);
    if (link === undefined) {
      return false;
    }
    if (link.state === "valid" && !this.spent.has(link.token)) {
      link.state = "expired";
    }
    return true;
  }
}

import type {
  Granted,
  ScriptedMember,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type {
  DirectoryMember,
  Member,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";

export class FakeMemberDirectory {
  private readonly removed = new Set<string>();
  private readonly reset = new Set<string>();
  private readonly renamed = new Map<string, string>();

  public get directoryNumber(): number {
    return this.renamed.size;
  }

  public isRemoved(id: string): boolean {
    return this.removed.has(id);
  }

  public listed(members: readonly ScriptedMember[]): Member[] {
    return this.present(members).map((member) => ({
      ...member,
      name: this.nameOf(member),
      deviceCount: this.reset.has(member.id) ? 0 : member.deviceCount,
    }));
  }

  public directory(members: readonly ScriptedMember[]): DirectoryMember[] {
    return this.present(members).map((member) => ({
      id: member.id,
      name: this.nameOf(member),
    }));
  }

  public nameOf({ id, name }: ScriptedMember): string {
    return this.renamed.get(id) ?? name;
  }

  public nameIn({ script, account }: Granted): string | null {
    const member = script.members.find(({ email }) => email === account.email);
    return member === undefined ? null : this.nameOf(member);
  }

  public rename(member: ScriptedMember, name: string): void {
    if (this.nameOf(member) !== name) {
      this.renamed.set(member.id, name);
    }
  }

  public signOut(
    member: ScriptedMember,
    why: "removed" | "reset",
  ): { devicesSignedOut: number } {
    const devicesSignedOut = this.reset.has(member.id) ? 0 : member.deviceCount;
    (why === "removed" ? this.removed : this.reset).add(member.id);
    return { devicesSignedOut };
  }

  private present(members: readonly ScriptedMember[]): ScriptedMember[] {
    return members.filter(({ id }) => !this.removed.has(id));
  }
}

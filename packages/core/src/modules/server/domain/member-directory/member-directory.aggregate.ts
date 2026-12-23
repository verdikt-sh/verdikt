import { Entity } from "@repo/core/libs/ddd/entity.base";
import type {
  DirectoryEntry,
  KnownMember,
  NamedMember,
  SessionMember,
} from "@repo/core/modules/server/domain/member-directory/member-directory.types";

export interface MemberDirectoryProps {
  entries: readonly DirectoryEntry[];
}

export class MemberDirectoryAggregate extends Entity<MemberDirectoryProps> {
  public static empty(orgId: string, at: Date): MemberDirectoryAggregate {
    return new MemberDirectoryAggregate({
      id: orgId,
      props: { entries: [] },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get orgId(): string {
    return this.id;
  }

  public get entries(): readonly DirectoryEntry[] {
    return this.props.entries;
  }

  public get members(): readonly NamedMember[] {
    return this.props.entries
      .filter((entry) => entry.listed)
      .map(({ id, name }) => ({ id, name }));
  }

  public get names(): ReadonlyMap<string, string> {
    return new Map(this.props.entries.map((entry) => [entry.id, entry.name]));
  }

  public refreshed(members: readonly NamedMember[], at: Date): boolean {
    const before = new Map(
      this.props.entries.map((entry) => [entry.id, entry]),
    );
    const listed = new Map(members.map((member) => [member.id, member.name]));
    const emails = new Map(
      this.props.entries.map((entry) => [entry.id, entry.email]),
    );
    const gone = this.props.entries
      .filter((entry) => !listed.has(entry.id))
      .map((entry) => ({ ...entry, listed: false }));
    const present = [...listed].map(([id, name]) => ({
      id,
      name,
      listed: true,
      email: emails.get(id) ?? null,
    }));
    this.props.entries = [...present, ...gone];
    this.touch(at);
    return this.props.entries.some(({ id, name, listed: isListed }) => {
      const known = before.get(id);
      return known?.name !== name || known.listed !== isListed;
    });
  }

  public rememberEmail({ id, email }: SessionMember): void {
    this.props.entries = this.props.entries.map((entry) =>
      entry.id === id ? { ...entry, email } : entry,
    );
  }

  public memberOf(memberId: string): KnownMember | null {
    const entry = this.props.entries.find(({ id }) => id === memberId);
    return entry === undefined
      ? null
      : { name: entry.name, email: entry.email };
  }

  public knows(memberId: string): boolean {
    return this.props.entries.some((entry) => entry.id === memberId);
  }

  public nameOf(memberId: string): string | null {
    return (
      this.props.entries.find((entry) => entry.id === memberId)?.name ?? null
    );
  }
}

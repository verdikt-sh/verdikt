import { type AggregateID, Entity } from "@repo/core/libs/ddd/entity.base";
import { ArgumentNotProvidedException } from "@repo/core/libs/exceptions/exception";

export interface ClaudeAccountProps {
  name: string;
  email: string | null;
  plan: string | null;
}

export interface SignedInAs {
  email: string | null;
  plan: string | null;
}

export interface AddClaudeAccountInput {
  id: AggregateID;
  name: string;
  at: Date;
}

function nameOf(name: string): string {
  const trimmed = name.trim();
  if (trimmed === "") {
    throw new ArgumentNotProvidedException("A Claude account needs a name");
  }
  return trimmed;
}

export class ClaudeAccountAggregate extends Entity<ClaudeAccountProps> {
  public static add({
    id,
    name,
    at,
  }: AddClaudeAccountInput): ClaudeAccountAggregate {
    return new ClaudeAccountAggregate({
      id,
      props: { name: nameOf(name), email: null, plan: null },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get name(): string {
    return this.props.name;
  }

  public get email(): string | null {
    return this.props.email;
  }

  public get plan(): string | null {
    return this.props.plan;
  }

  public get addedAt(): Date {
    return this.createdAt;
  }

  public rename(name: string, at: Date): void {
    this.props.name = nameOf(name);
    this.touch(at);
  }

  public signedIn({ email, plan }: SignedInAs, at: Date): void {
    this.props.email = email;
    this.props.plan = plan;
    this.touch(at);
  }
}

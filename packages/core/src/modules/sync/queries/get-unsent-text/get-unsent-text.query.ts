import { Query } from "@nestjs/cqrs";

export interface GetUnsentTextProps {
  orgId: string;
  id: string;
}

export class GetUnsentTextQuery extends Query<string | null> {
  public constructor(public readonly props: GetUnsentTextProps) {
    super();
  }
}

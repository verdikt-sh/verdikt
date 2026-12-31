import { Injectable, type OnModuleInit } from "@nestjs/common";

import { AccountsService } from "~/accounts/accounts.service";
import { StoredKindsService } from "~/storage/stored-kinds.service";

@Injectable()
export class StoredMembersService implements OnModuleInit {
  public constructor(
    private readonly accounts: AccountsService,
    private readonly kinds: StoredKindsService,
  ) {}

  public onModuleInit(): void {
    this.kinds.registerFixed({
      name: "members",
      measure: () => this.accounts.stored(),
    });
  }
}

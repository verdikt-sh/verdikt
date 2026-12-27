import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  SECRET_FILE_PORT,
  type SecretFilePort,
} from "@repo/core/modules/flow-secret/adapters/secret-file/secret-file.port";
import {
  EMPTY_SHELF,
  type SecretPlace,
  type SecretShelf,
} from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
import { SecretShelfTextService } from "@repo/core/modules/flow-secret/services/secret-shelf-text/secret-shelf-text.service";
import type { SecretName } from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import { SecretStoreService } from "@repo/core/modules/secret-store/secret-store.service";

export const FLOW_SECRETS: SecretName = "flow:secrets";

export type Shelved =
  | { state: "kept"; place: SecretPlace; shelf: SecretShelf }
  | { state: "none" }
  | { state: "unreadable"; from: UnreadableFrom };

type UnreadableFrom = "file" | "keychain-text" | "keychain";

@Injectable()
export class SecretShelfKeepService {
  private keychain: Promise<boolean> | null = null;

  public constructor(
    private readonly store: SecretStoreService,
    @Inject(SECRET_FILE_PORT) private readonly file: SecretFilePort,
    private readonly clock: ClockService,
    private readonly texts: SecretShelfTextService,
  ) {}

  public fileLocation(): string {
    return this.file.location();
  }

  public shelfOf(shelved: Shelved): SecretShelf {
    return shelved.state === "kept" ? shelved.shelf : EMPTY_SHELF;
  }

  public async load(): Promise<Shelved> {
    let text: string | null;
    try {
      text = await this.file.read();
    } catch {
      return { state: "unreadable", from: "file" };
    }
    if (text !== null) {
      const shelf = this.texts.fromFile(text, this.clock.now());
      return shelf === null
        ? { state: "unreadable", from: "file" }
        : { state: "kept", place: "file", shelf };
    }
    const read = await this.store.get(FLOW_SECRETS);
    if (read.state === "kept") {
      const shelf = this.texts.fromKeychain(read.value);
      return shelf === null
        ? { state: "unreadable", from: "keychain-text" }
        : { state: "kept", place: "keychain", shelf };
    }
    if (read.state === "unreadable") {
      return { state: "unreadable", from: "keychain" };
    }
    return (await this.canKeep())
      ? { state: "kept", place: "keychain", shelf: EMPTY_SHELF }
      : { state: "none" };
  }

  public async placeFor(shelved: Shelved): Promise<SecretPlace | null> {
    if (shelved.state === "kept") {
      return shelved.place;
    }
    if (shelved.state === "none") {
      return null;
    }
    if (shelved.from === "file") {
      return "file";
    }
    return shelved.from === "keychain-text" ||
      (await this.store.isLost(FLOW_SECRETS))
      ? "keychain"
      : null;
  }

  public async write(place: SecretPlace, shelf: SecretShelf): Promise<boolean> {
    if (place === "keychain") {
      return this.store.set(FLOW_SECRETS, this.texts.toKeychain(shelf));
    }
    return this.wroteFile(() => this.file.write(this.texts.toFile(shelf)));
  }

  public async replace(
    place: SecretPlace,
    shelf: SecretShelf,
  ): Promise<boolean> {
    if (place === "keychain") {
      return this.store.replace(FLOW_SECRETS, this.texts.toKeychain(shelf));
    }
    return this.wroteFile(() => this.file.replace(this.texts.toFile(shelf)));
  }

  private async wroteFile(write: () => Promise<void>): Promise<boolean> {
    try {
      await write();
      return true;
    } catch {
      return false;
    }
  }

  private canKeep(): Promise<boolean> {
    this.keychain ??= this.store.canKeep().then((answer) => {
      if (!answer) {
        this.keychain = null;
      }
      return answer;
    });
    return this.keychain;
  }
}

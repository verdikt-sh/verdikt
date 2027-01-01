interface Owed<Item> {
  asked: number;
  left: Item[];
  failed: Item[];
}

export interface OwedWork<Owner, Item> {
  keyOf(owner: Owner): string;
  asked(owner: Owner): Promise<number | null>;
  list(owner: Owner): Promise<Item[]>;
  done(owner: Owner, asked: number): Promise<void>;
}

export class OwedQueue<Owner, Item> {
  private readonly owed = new Map<string, Owed<Item>>();

  public constructor(private readonly work: OwedWork<Owner, Item>) {}

  public async next(owner: Owner): Promise<Item | null> {
    const asked = await this.work.asked(owner);
    if (asked === null) {
      this.owed.delete(this.work.keyOf(owner));
      return null;
    }
    const owed = await this.owedTo(owner, asked);
    const [next] = owed.left;
    if (next !== undefined) {
      return next;
    }
    if (owed.failed.length > 0) {
      owed.left = owed.failed;
      owed.failed = [];
    } else {
      await this.work.done(owner, asked);
    }
    return null;
  }

  public settled(owner: Owner): void {
    this.owed.get(this.work.keyOf(owner))?.left.shift();
  }

  public failed(owner: Owner): void {
    const owed = this.owed.get(this.work.keyOf(owner)) ?? null;
    const failed = owed?.left.shift();
    if (owed !== null && failed !== undefined) {
      owed.failed.push(failed);
    }
  }

  private async owedTo(owner: Owner, asked: number): Promise<Owed<Item>> {
    const key = this.work.keyOf(owner);
    const known = this.owed.get(key) ?? null;
    if (known?.asked === asked) {
      return known;
    }
    const owed: Owed<Item> = {
      asked,
      left: await this.work.list(owner),
      failed: [],
    };
    this.owed.set(key, owed);
    return owed;
  }
}

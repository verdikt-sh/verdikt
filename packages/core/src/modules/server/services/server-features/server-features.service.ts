import { Injectable } from "@nestjs/common";

interface Answer {
  origin: string;
  features: ReadonlySet<string>;
}

@Injectable()
export class ServerFeaturesService {
  private readonly seen = new Map<string, ReadonlySet<string>>();
  private lastAnswer: Answer | null = null;

  public saw(orgId: string, features: readonly string[]): void {
    this.seen.set(orgId, new Set(features));
  }

  public answered(origin: string, features: readonly string[]): void {
    this.lastAnswer = { origin, features: new Set(features) };
  }

  public follow(orgId: string, origin: string | null): void {
    const answer = this.lastAnswer;
    this.lastAnswer = null;
    if (answer?.origin === origin) {
      this.seen.set(orgId, answer.features);
    } else {
      this.seen.delete(orgId);
    }
  }

  public offers(orgId: string, feature: string): boolean {
    return this.seen.get(orgId)?.has(feature) ?? false;
  }
}

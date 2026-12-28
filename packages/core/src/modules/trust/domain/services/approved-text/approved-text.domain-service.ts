import { Injectable } from "@nestjs/common";

export interface ApprovedScript {
  content: string;
  secrets: readonly string[];
}

@Injectable()
export class ApprovedTextDomainService {
  public of({ content, secrets }: ApprovedScript): string {
    const names = [...new Set(secrets)].toSorted();
    return names.length === 0
      ? content
      : `Receives these flow secrets: ${names.join(", ")}\n\n${content}`;
  }
}

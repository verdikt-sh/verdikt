import { Injectable } from "@nestjs/common";

export interface ConversationFolders {
  folders: readonly string[];
  isNamed: (inside: readonly string[]) => boolean;
}

const SEPARATOR = "/";

function partsOf(path: string): string[] {
  return path.split(SEPARATOR);
}

function isPlain(part: string): boolean {
  return part !== "" && part !== "." && part !== "..";
}

@Injectable()
export class ConversationFileDomainService {
  public accepts(file: string, among: ConversationFolders): boolean {
    if (!file.startsWith(SEPARATOR) || !partsOf(file).slice(1).every(isPlain)) {
      return false;
    }
    return among.folders.some((folder) => {
      const inside = this.insideOf(file, folder);
      return inside !== null && among.isNamed(inside);
    });
  }

  private insideOf(file: string, folder: string): string[] | null {
    const prefix = folder.endsWith(SEPARATOR)
      ? folder
      : `${folder}${SEPARATOR}`;
    return file.startsWith(prefix) ? partsOf(file.slice(prefix.length)) : null;
  }
}

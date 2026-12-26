import { Injectable } from "@nestjs/common";

const FILE_NAME_MAX_BYTES = 255;
const EXTENSION = /(?<=[^/])\.[^./]{1,16}$/u;

function bytesOf(text: string): number {
  return new TextEncoder().encode(text).length;
}

@Injectable()
export class DocumentNameDomainService {
  public numbered(path: string, number: number): string {
    const folder = path.slice(0, path.lastIndexOf("/") + 1);
    const name = path.slice(folder.length);
    const extension = EXTENSION.exec(name)?.[0] ?? "";
    const end = `-${String(number)}${extension}`;
    const stem = Array.from(name.slice(0, name.length - extension.length));
    while (bytesOf(`${stem.join("")}${end}`) > FILE_NAME_MAX_BYTES) {
      stem.pop();
    }
    return `${folder}${stem.join("")}${end}`;
  }
}

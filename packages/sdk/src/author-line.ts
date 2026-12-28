export interface WrittenWords {
  readonly author: { readonly name: string };
  readonly writtenWith: string | null;
}

export function viaText(writtenWith: string | null): string {
  return writtenWith === null ? "" : ` via ${writtenWith}`;
}

export function authorLine({ author, writtenWith }: WrittenWords): string {
  return `${author.name}${viaText(writtenWith)}`;
}

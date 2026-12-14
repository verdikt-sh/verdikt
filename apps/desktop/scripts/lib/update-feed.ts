import { parse, stringify } from "yaml";

import { arrayField, isObject, stringField } from "./json-fields.js";

export function mergeUpdateFeeds(feeds: readonly string[]): string {
  const parsed: unknown[] = feeds.map((feed): unknown => parse(feed));
  const first = parsed[0];
  if (!isObject(first)) {
    throw new Error("no feed to merge");
  }
  const version = stringField(first, "version");
  const files: object[] = [];
  let releaseDate: string | null = null;
  for (const feed of parsed) {
    const other = stringField(feed, "version");
    if (other !== version) {
      throw new Error(`the feeds are of versions ${version} and ${other}`);
    }
    const listed = arrayField(feed, "files").filter(isObject);
    if (listed.length === 0) {
      throw new Error("a feed lists no file");
    }
    for (const file of listed) {
      const url = stringField(file, "url");
      if (files.some((known) => stringField(known, "url") === url)) {
        throw new Error(`${url} is listed twice`);
      }
      files.push(file);
    }
    const date: unknown = Reflect.get(Object(feed), "releaseDate");
    if (
      typeof date === "string" &&
      (releaseDate === null || date > releaseDate)
    ) {
      releaseDate = date;
    }
  }
  files.sort((a, b) =>
    stringField(a, "url").localeCompare(stringField(b, "url")),
  );
  const [main] = files;
  return stringify({
    version,
    files,
    path: stringField(main, "url"),
    sha512: stringField(main, "sha512"),
    ...(releaseDate === null ? {} : { releaseDate }),
  });
}

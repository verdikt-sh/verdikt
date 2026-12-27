import { describe, expect, it } from "vitest";

import { errorIn, listPageIn } from "./s3-xml";

describe("listPageIn", () => {
  it("reads the keys and where the next page starts", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
        <Name>northwind</Name><Prefix></Prefix><IsTruncated>true</IsTruncated>
        <Contents><Key>org/aa/1</Key><Size>7</Size></Contents>
        <Contents><Size>7</Size><Key>a&amp;b&lt;&#39;&#x22;</Key></Contents>
        <NextContinuationToken>1&#43;a==</NextContinuationToken>
      </ListBucketResult>`;

    expect(listPageIn(xml)).toEqual({
      keys: ["org/aa/1", "a&b<'\""],
      nextPage: "1+a==",
    });
  });

  it("reads an empty list, and an end", () => {
    expect(
      listPageIn(
        "<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>",
      ),
    ).toEqual({ keys: [], nextPage: null });
  });

  it.each([
    "",
    "<html></html>",
    "<Error><Code>NoSuchBucket</Code></Error>",
    "<ListBucketResult><IsTruncated>true</IsTruncated></ListBucketResult>",
  ])(
    "takes %j for no list, or for one that does not say how to go on",
    (xml) => {
      expect(listPageIn(xml)).toBeNull();
    },
  );
});

describe("errorIn", () => {
  it("reads the code and the message, and nothing else", () => {
    expect(
      errorIn(
        "<Error><Code>AccessDenied</Code><Message>It&apos;s closed</Message><AWSAccessKeyId>a-key</AWSAccessKeyId></Error>",
      ),
    ).toEqual({ code: "AccessDenied", message: "It's closed" });
  });

  it("reads no error in a page of something else", () => {
    expect(errorIn("<html><Code>x</Code></html>")).toBeNull();
    expect(errorIn("<Error></Error>")).toEqual({ code: null, message: null });
  });
});

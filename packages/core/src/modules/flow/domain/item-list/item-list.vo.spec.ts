import { ItemListVO } from "@repo/core/modules/flow/domain/item-list/item-list.vo";
import { describe, expect, it } from "vitest";

describe("ItemListVO", () => {
  it("reads one item per line, or a JSON list", () => {
    expect(new ItemListVO({ text: "api\n\n web \n" }).items()).toEqual([
      "api",
      "web",
    ]);
    expect(
      new ItemListVO({ text: '["api", 2, { "label": "web" }]' }).items(),
    ).toEqual(["api", "2", { label: "web" }]);
  });

  it("fills a value with quotes and line breaks inside a written list without breaking it", () => {
    const list = new ItemListVO({
      text: '["{x}", { "label": "one", "args": "say {x}", "tags": ["{x}"] }]',
    });

    expect(
      list.filledWith((text) => text.replace("{x}", 'a "b"\nc')).items(),
    ).toEqual([
      'a "b"\nc',
      { label: "one", args: 'say a "b"\nc', tags: ['a "b"\nc'] },
    ]);
  });

  it("reads the list a reference gives", () => {
    expect(
      new ItemListVO({ text: "{x}" }).filledWith(() => '["a", "b"]').items(),
    ).toEqual(["a", "b"]);
  });
});

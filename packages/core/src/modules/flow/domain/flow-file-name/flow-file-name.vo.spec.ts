import { FlowFileNameVO } from "@repo/core/modules/flow/domain/flow-file-name/flow-file-name.vo";
import { describe, expect, it } from "vitest";

describe("FlowFileNameVO", () => {
  it("takes a .yaml or a .yml file as a flow file, named without its extension", () => {
    expect(new FlowFileNameVO({ file: "ship.yaml" }).flowName()).toBe("ship");
    expect(new FlowFileNameVO({ file: "ship.yml" }).extension()).toBe(".yml");
  });

  it("takes no other file, nor a file that is only an extension", () => {
    expect(new FlowFileNameVO({ file: "ship.json" }).extension()).toBeNull();
    expect(new FlowFileNameVO({ file: ".yaml" }).flowName()).toBeNull();
  });
});

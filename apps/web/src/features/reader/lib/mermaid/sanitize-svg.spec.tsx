import { expect, it } from "vitest";

import { sanitizeSvg } from "~/features/reader/lib/mermaid/sanitize-svg";

const FLOWCHART = `<svg id="vkd1b" width="100%" xmlns="http://www.w3.org/2000/svg" class="flowchart" style="max-width: 276px;" viewBox="0 0 276 499" role="graphics-document document" aria-roledescription="flowchart-v2"><style>#vkd1b{font-family:"Inter Variable";font-size:14px;fill:#333;}#vkd1b .node rect{fill:#fff;stroke:#999;}</style><g><marker id="vkd1b_flowchart-v2-pointEnd" viewBox="0 0 10 10" refX="5" refY="5"><path d="M 0 0 L 10 5 L 0 10 z" class="arrowMarkerPath"></path></marker><g class="edgePaths"><path d="M10,10L100,100" class="flowchart-link" marker-end="url(#vkd1b_flowchart-v2-pointEnd)" style="stroke-width:2px;"></path></g><g class="node" id="vkd1b-flowchart-A-0"><rect width="80" height="40"></rect><text><tspan x="0" dy="1em">Request</tspan></text></g></g></svg>`;

const LINKED_NODE = `<svg id="vkd1b" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 200 120"><g class="root"><g class="nodes"><a xlink:href="https://example.com" target="_blank" data-look="classic" class="clickable" transform="translate(100, 60)"><g class="node default" id="vkd1b-flowchart-A-0"><rect class="basic label-container" x="-40" y="-20" width="80" height="40"></rect><g class="label" transform="translate(-20, -10)"><text><tspan>Home</tspan></text></g></g></a></g></g></svg>`;

function svgOf(svg: string): string {
  const clean = sanitizeSvg(svg);
  return clean.status === "clean" ? clean.svg : "";
}

function parsed(svg: string): SVGSVGElement {
  const holder = document.createElement("div");
  holder.innerHTML = svg;
  const element = holder.querySelector("svg");
  if (element === null) throw new Error("no svg");
  return element;
}

it("keeps a flowchart whole: its style, its markers and its text", () => {
  const svg = parsed(svgOf(FLOWCHART));

  expect(svg.id).toBe("vkd1b");
  expect(svg.querySelector("style")?.textContent).toContain(
    "#vkd1b .node rect",
  );
  expect(svg.querySelector("marker")?.id).toBe("vkd1b_flowchart-v2-pointEnd");
  expect(svg.querySelector(".flowchart-link")?.getAttribute("marker-end")).toBe(
    "url(#vkd1b_flowchart-v2-pointEnd)",
  );
  expect(svg.querySelector("tspan")?.textContent).toBe("Request");
});

it("takes its size from the viewBox, not from the column", () => {
  const svg = parsed(svgOf(FLOWCHART));

  expect(sanitizeSvg(FLOWCHART)).toMatchObject({
    status: "clean",
    width: 276,
    height: 499,
  });
  expect(svg).toHaveAttribute("width", "276");
  expect(svg).toHaveAttribute("height", "499");
  expect(svg.getAttribute("style") ?? "").not.toContain("max-width");
});

it("drops links, images, uses, foreign objects and every href", () => {
  const clean = svgOf(
    `<svg viewBox="0 0 10 10" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><a href="https://example.com"><text>Link</text></a><image href="https://example.com/a.png"></image><use xlink:href="#a"></use><foreignObject><div>html</div></foreignObject><linearGradient id="g" href="https://example.com/g"></linearGradient><text>kept</text></svg>`,
  );
  const svg = parsed(clean);

  expect(svg.querySelector("a, image, use, foreignObject")).toBeNull();
  expect(clean).not.toContain("href");
  expect(clean).not.toContain("example.com");
  expect(clean).not.toContain("html");
  expect(svg).toHaveTextContent("kept");
});

it("drops a style or a paint that reaches outside the diagram", () => {
  const clean = svgOf(
    `<svg viewBox="0 0 10 10" xmlns="http://www.w3.org/2000/svg"><rect fill="url(https://example.com/f)" stroke="url(#local)"></rect><circle style="fill:url('https://example.com/c')"></circle><path style="stroke:url(#local)"></path></svg>`,
  );
  const svg = parsed(clean);

  expect(clean).not.toContain("example.com");
  expect(svg.querySelector("rect")?.getAttribute("stroke")).toBe("url(#local)");
  expect(svg.querySelector("path")?.getAttribute("style")).toBe(
    "stroke:url(#local)",
  );
});

it("keeps a node a link wrapped in place, without the link", () => {
  const clean = svgOf(LINKED_NODE);
  const svg = parsed(clean);

  expect(svg.querySelector("a")).toBeNull();
  expect(clean).not.toContain("href");
  expect(clean).not.toContain("example.com");
  expect(clean).not.toContain("_blank");
  const wrapper = svg.querySelector(".nodes > g");
  expect(wrapper).toHaveAttribute("transform", "translate(100, 60)");
  expect(wrapper).toHaveAttribute("class", "clickable");
  expect(wrapper?.namespaceURI).toBe("http://www.w3.org/2000/svg");
  expect(wrapper?.querySelector(":scope > .node rect")).not.toBeNull();
  expect(wrapper).toHaveTextContent("Home");
});

it("refuses a drawing whose style sheet imports or reaches outside", () => {
  expect(
    sanitizeSvg(
      `<svg viewBox="0 0 10 10"><style>@import "https://example.com/a.css";</style></svg>`,
    ),
  ).toEqual({ status: "reaches-outside" });
  expect(
    sanitizeSvg(
      `<svg viewBox="0 0 10 10"><style>.a{fill:\\75 rl(https://example.com/x)}</style></svg>`,
    ),
  ).toEqual({ status: "reaches-outside" });
});

it("finds no drawing in what has no size or is no drawing", () => {
  expect(sanitizeSvg(`<svg><text>no box</text></svg>`)).toEqual({
    status: "unreadable",
  });
  expect(sanitizeSvg(`<svg viewBox="0 0 0 10"></svg>`)).toEqual({
    status: "unreadable",
  });
  expect(sanitizeSvg(`<p>not a drawing</p>`)).toEqual({
    status: "unreadable",
  });
});

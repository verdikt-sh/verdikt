import type { CSSProperties as StandardProperties } from "react";

declare module "react" {
  interface CSSProperties {
    "--row-top"?: StandardProperties["top"];
    "--row-height"?: StandardProperties["height"];
    "--list-height"?: StandardProperties["height"];
    "--line-width"?: StandardProperties["width"];
    "--column-width"?: StandardProperties["width"];
    "--columns-width"?: StandardProperties["width"];
    "--columns-before"?: StandardProperties["paddingLeft"];
    "--link-left"?: StandardProperties["left"];
    "--grid-columns"?: StandardProperties["gridTemplateColumns"];
    "--grid-gap"?: StandardProperties["gap"];
    "--block-gap"?: StandardProperties["paddingTop"];
    "--sidebar-width"?: StandardProperties["left"];
    "--window-controls-inset"?: StandardProperties["paddingLeft"];
    "--drag-x"?: StandardProperties["left"];
    "--drag-y"?: StandardProperties["top"];
    "--drop-left"?: StandardProperties["left"];
    "--drop-top"?: StandardProperties["top"];
    "--drop-height"?: StandardProperties["height"];
    "--card-top"?: StandardProperties["top"];
    "--cards-end"?: StandardProperties["minHeight"];
    "--footer-room"?: StandardProperties["paddingBottom"];
    "--share"?: StandardProperties["flexGrow"];
    "--page-zoom"?: number;
    "--page-ratio"?: StandardProperties["aspectRatio"];
    "--page-x"?: StandardProperties["left"];
    "--page-y"?: StandardProperties["top"];
    "--banner-y"?: StandardProperties["translate"];
    "--banner-scale"?: StandardProperties["scale"];
    "--banner-layer"?: StandardProperties["zIndex"];
    "--countdown-duration"?: StandardProperties["animationDuration"];
    "--clear-x"?: StandardProperties["right"];
    "--clear-y"?: StandardProperties["top"];
    "--stack-height"?: StandardProperties["height"];
    "--box-x"?: StandardProperties["left"];
    "--box-y"?: StandardProperties["top"];
    "--box-width"?: StandardProperties["width"];
    "--box-height"?: StandardProperties["height"];
  }
}

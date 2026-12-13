// The served slideshow page: a static HTML shell that mounts the esbuild
// bundle of page/main.js (see scripts/build-page.mjs — the bundle arrives as
// a JSON-escaped string constant, so page source may use backticks freely),
// and the compressed mermaid build the page loads from this plugin's own
// route and inflates itself when a slide carries a diagram. Peckboard's
// plugin-page CSP allows only same-origin loads, so no asset comes from a CDN.

import { MERMAID_DATA_JS, PAGE_JS } from "./generated/pageBundle";

export { MERMAID_DATA_JS };

export const PAGE: string =
  "<!doctype html>\n" +
  '<html lang="en"><head><meta charset="utf-8"/>' +
  '<meta name="viewport" content="width=device-width, initial-scale=1"/>' +
  "<title>Project Planner</title></head>" +
  '<body><div id="app"></div>' +
  "<script>" +
  PAGE_JS +
  "</script></body></html>\n";

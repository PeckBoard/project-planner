import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MAX_BATCH } from "../src/prompt";
import { SECTION_IDS } from "../src/sections";

// manifest.json is static (embedded into the component by `peck-plugin
// pack`); these tests keep it in step with the code it describes.
const manifest = JSON.parse(
  readFileSync(new URL("../manifest.json", import.meta.url), "utf8"),
);
const pkg = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);

describe("manifest", () => {
  it("carries the required identity fields", () => {
    expect(manifest.id).toBe("project-planner");
    expect(manifest.name).toBe("Project Planner");
    expect(manifest.description).toBeTruthy();
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(manifest.concurrency).toBe(1);
  });

  it("declares only hook and route shapes core accepts", () => {
    expect(manifest.hooks).toEqual([
      "mcp.tool.invoke",
      "http.request.before",
      "http.request.authed",
    ]);
    for (const route of manifest.routes.authed) {
      expect(["GET", "POST"]).toContain(route.method);
      expect(route.path).toMatch(/^\/api\/plugin-ui\/project-planner\/[a-z]+$/);
    }
    expect(manifest.routes.public).toEqual([
      { method: "GET", path: "/plugin-api/v1/project-planner" },
      { method: "GET", path: "/plugin-api/v1/project-planner/mermaid.js" },
    ]);
  });

  it("requests exactly the capabilities the code uses", () => {
    expect([...manifest.capabilities].sort()).toEqual(
      [
        "store", // per-repo interview state
        "models", // model picker on the start slide
        "sessions-read", // event tail + session existence
        "sessions-write", // create, dispatch, system prompt
        "sessions-control", // clear_first on the per-batch dispatch
        "files-read", // read the definition files, discover repos
        "files-write", // write the definition files
        "user-authority", // the authenticated slideshow routes
      ].sort(),
    );
    expect(manifest.network).toBeUndefined();
    expect(manifest.settings).toBeUndefined();
    expect(manifest.ui.connect).toBeUndefined();
    expect(manifest.ui.popups).toBeUndefined();
  });

  it("launches ONLY from the repo browser — no folder-level surface", () => {
    // A global sidebar page carries no x-peckboard-* scope header, and
    // folder/project/session buttons would put the planner back at the
    // folder level. The single folder item is repo_scoped: core hides it
    // from folder surfaces and offers it per repo row.
    expect(manifest.ui.items).toHaveLength(1);
    const item = manifest.ui.items[0];
    expect(item.kind).toBe("folder");
    expect(item.repo_scoped).toBe(true);
    expect(item.path).toBe("/plugin-api/v1/project-planner");
  });

  it("names MCP tools within core's charset rule", () => {
    const names = manifest.mcp_tools.map((t: any) => t.name);
    expect(names).toEqual([
      "project_planner_ask",
      "project_planner_queue",
      "project_planner_write_definition",
      "project_planner_read_section",
      "project_planner_finish",
    ]);
    for (const n of names) {
      expect(n).toMatch(/^[a-z0-9_]{1,64}$/);
    }
  });

  it("asks a batch of 1 to MAX_BATCH self-contained slides", () => {
    const ask = manifest.mcp_tools.find(
      (t: any) => t.name === "project_planner_ask",
    );
    expect(ask.input_schema.required).toEqual(["questions"]);
    const batch = ask.input_schema.properties.questions;
    expect([batch.minItems, batch.maxItems]).toEqual([1, MAX_BATCH]);
    expect(ask.description).toContain(`1 to ${MAX_BATCH} slides`);
    expect(batch.items.required).toEqual([
      "topic",
      "section",
      "kind",
      "question",
      "why",
    ]);
    expect(batch.items.properties.kind.enum).toEqual(["choice", "fill"]);
    expect(ask.description).toMatch(
      /never include a follow-up that depends on another question/,
    );
  });

  it("lists every definition section in each section enum", () => {
    const enums: string[][] = [];
    const walk = (v: any) => {
      if (!v || typeof v !== "object") return;
      if (v.properties?.section?.enum) enums.push(v.properties.section.enum);
      for (const x of Object.values(v)) walk(x);
    };
    walk(manifest.mcp_tools);
    expect(enums.length).toBe(3); // ask (slide), write_definition, read_section
    for (const e of enums) expect(e).toEqual(SECTION_IDS);
  });
});

// The registry compares its version against what the LOADED component's
// manifest reports. If the manifest lags package.json, every upgrade
// "succeeds" but the upgrade-available chip never clears (happened with 0.3.0).
describe("manifest version source", () => {
  it("matches package.json exactly", () => {
    expect(manifest.version).toBe(pkg.version);
  });
});

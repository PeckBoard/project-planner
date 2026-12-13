// The component export `handle` over fake host functions
// (`setHostFunctionsForTesting`, see fakeHost.ts): hook routing, the page and
// its bundled mermaid route, the authed routes, the agent tools, and the
// errors a narrower grant produces.

import { beforeEach, describe, expect, it } from "vitest";
import {
  docStore,
  hostCalls,
  resetHostFunctions,
  restrictHostFunctions,
  setHandlers,
} from "./fakeHost";
import { handle } from "../src/index";
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";

const FOLDER = "f-1";

function verdict(out: string): any {
  return JSON.parse(out);
}

function http(
  hook: string,
  method: string,
  path: string,
  query = "",
  body = "",
): any {
  const v = verdict(
    handle(
      hook,
      JSON.stringify({ method, path, query, body, headers: {}, params: {} }),
    ),
  );
  expect(v.verdict).toBe("allow");
  const p = v.payload;
  const ct = p.headers["content-type"] as string;
  return {
    status: p.status,
    ct,
    body: ct.startsWith("application/json") ? JSON.parse(p.body) : p.body,
  };
}

function tool(name: string, args: unknown, context: unknown): any {
  return verdict(
    handle(
      "mcp.tool.invoke",
      JSON.stringify({ tool: name, arguments: args, context }),
    ),
  );
}

function folderHandlers(): Record<string, (input: any) => unknown> {
  const store = docStore();
  return {
    ...store.handlers,
    peckboard_caller_scope: () => ({
      folder_id: FOLDER,
      project_id: null,
      session_id: null,
      authority: true,
    }),
    peckboard_list_project_files: () => ({
      files: [{ path: "src/main.rs", size: 10 }],
      truncated: false,
    }),
    peckboard_read_file: ({ path }: any) => {
      if (path === ".git/HEAD")
        return {
          content: "ref: refs/heads/main\n",
          truncated: false,
          size: 21,
        };
      throw `no such file: ${path}`;
    },
    peckboard_list_models: () => ({
      models: [
        {
          id: "mock:mcp",
          display_name: "Mock",
          provider: "mock",
          account_id: null,
          thinking: true,
          tier: 1,
        },
      ],
    }),
  };
}

beforeEach(() => {
  resetHostFunctions();
  setHandlers(folderHandlers());
});

describe("handle", () => {
  it("skips hooks it does not serve", () => {
    expect(verdict(handle("timer.tick", "{}"))).toEqual({ verdict: "skip" });
  });

  it("tolerates an empty or malformed payload", () => {
    expect(verdict(handle("mcp.tool.invoke", "")).verdict).toBe("cancel");
    expect(
      verdict(handle("http.request.before", "not json")).payload.status,
    ).toBe(404);
  });

  it("serves the page with its script inline and no external loads", () => {
    const r = http(
      "http.request.before",
      "GET",
      "/plugin-api/v1/project-planner",
    );
    expect(r.status).toBe(200);
    expect(r.ct).toMatch(/^text\/html/);
    expect(r.body).toContain("<title>Project Planner</title>");
    expect(r.body).not.toMatch(/<script[^>]+src=/);
    expect(r.body).not.toContain("cdn.jsdelivr.net");
    expect(r.body).toContain("/plugin-api/v1/project-planner/mermaid.js");
  });

  it("serves the compressed mermaid build, which inflates to the published file", () => {
    const r = http(
      "http.request.before",
      "GET",
      "/plugin-api/v1/project-planner/mermaid.js",
    );
    expect(r.status).toBe(200);
    expect(r.ct).toMatch(/^text\/javascript/);
    const m = /^window\.__plannerMermaidDeflated=("[A-Za-z0-9+/=]+");\n$/.exec(
      r.body,
    );
    expect(m).not.toBeNull();
    const inflated = inflateRawSync(Buffer.from(JSON.parse(m![1]), "base64"));
    const published = readFileSync(
      new URL("../node_modules/mermaid/dist/mermaid.min.js", import.meta.url),
    );
    expect(inflated.equals(published)).toBe(true);
    expect(r.body.length).toBeLessThan(published.length / 2);
    expect(hostCalls).toEqual([]);
  });

  it("the page inflates mermaid in the browser, never from a CDN", () => {
    const r = http(
      "http.request.before",
      "GET",
      "/plugin-api/v1/project-planner",
    );
    expect(r.body).toContain('DecompressionStream("deflate-raw")');
    expect(r.body).toContain("__plannerMermaidDeflated");
  });

  it("answers 404 for other public paths", () => {
    expect(
      http("http.request.before", "GET", "/plugin-api/v1/project-planner/x")
        .status,
    ).toBe(404);
  });

  it("lists the folder's repos through the files and store host functions", () => {
    const r = http(
      "http.request.authed",
      "GET",
      "/api/plugin-ui/project-planner/repos",
    );
    expect(r.status).toBe(200);
    expect(r.body.repos).toEqual([
      expect.objectContaining({
        path: ".",
        branch: "main",
        status: "idle",
        definition_exists: false,
      }),
    ]);
    const names = new Set(hostCalls.map((c) => c.name));
    expect(names).toContain("peckboard_caller_scope");
    expect(names).toContain("peckboard_list_project_files");
    expect(names).toContain("peckboard_store_get");
  });

  it("offers the model picker on an idle repo", () => {
    const r = http(
      "http.request.authed",
      "GET",
      "/api/plugin-ui/project-planner/state",
      "repo=.",
    );
    expect(r.status).toBe(200);
    expect(r.body.status).toBe("idle");
    expect(r.body.models).toEqual([
      { id: "mock:mcp", display_name: "Mock", tier: 1 },
    ]);
  });

  it("starts an interview: creates the session and dispatches the kickoff", () => {
    setHandlers({
      ...folderHandlers(),
      peckboard_create_session: () => ({ session: { id: "s-planner" } }),
    });
    const r = http(
      "http.request.authed",
      "POST",
      "/api/plugin-ui/project-planner/start",
      "",
      JSON.stringify({ repo: ".", model: "mock:mcp" }),
    );
    expect(r).toMatchObject({ status: 200, body: { ok: true } });
    const create = hostCalls.find((c) => c.name === "peckboard_create_session");
    expect(create?.input).toMatchObject({
      model: "mock:mcp",
      is_temp: true,
      expert_kind: "project-planner",
    });
    const dispatch = hostCalls.find(
      (c) => c.name === "peckboard_dispatch_capture",
    );
    expect(dispatch?.input).toMatchObject({
      session_id: "s-planner",
      clear_first: false,
    });
  });

  it("refuses the agent tools to any session but the interview's own", () => {
    const v = tool(
      "project_planner_queue",
      { add: ["x"] },
      { sessionId: "s-other", folderId: FOLDER },
    );
    expect(v.verdict).toBe("allow");
    expect(v.payload.error).toMatch(
      /reserved for the Project Planner interview session/,
    );
  });

  it("cancels an unknown tool", () => {
    expect(tool("nope", {}, {}).verdict).toBe("cancel");
  });

  it("turns a denied host call into a 400 the page shows", () => {
    setHandlers({
      ...folderHandlers(),
      peckboard_list_models: () => {
        throw "denied: capability 'models' is not granted";
      },
    });
    const r = http(
      "http.request.authed",
      "GET",
      "/api/plugin-ui/project-planner/state",
      "repo=.",
    );
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/^denied: capability 'models'/);
  });

  it("reports a host function outside the manifest as unavailable", () => {
    restrictHostFunctions(["caller_scope"]);
    const r = http(
      "http.request.authed",
      "GET",
      "/api/plugin-ui/project-planner/repos",
    );
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/not available/);
  });
});

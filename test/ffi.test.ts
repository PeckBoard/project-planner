import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The component build imports only the host functions of the capabilities
// manifest.json requests. A call to a function outside them compiles fine
// and then fails at runtime ("not available") — silently, where callers
// swallow it as a graceful degrade. Guard the capability list against the
// calls actually made in src/.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");

// Host function → capability (plan: "Capability → imports"); null = always
// allowed.
const CAPABILITY: Record<string, string | null> = {
  store_put: "store",
  store_get: "store",
  store_list: "store",
  store_delete: "store",
  caller_scope: null,
  log: null,
  list_models: "models",
  create_session: "sessions-write",
  dispatch_capture: "sessions-write",
  set_session_system_prompt: "sessions-write",
  session_events: "sessions-read",
  list_sessions_brief: "sessions-read",
  read_file: "files-read",
  list_project_files: "files-read",
  write_file: "files-write",
};

function calledHostFns(): Set<string> {
  const names = new Set<string>();
  for (const file of readdirSync(SRC)) {
    if (!file.endsWith(".ts")) continue;
    const src = readFileSync(path.join(SRC, file), "utf8");
    for (const m of src.matchAll(
      /hostCall\(\s*"(?:peckboard_)?([A-Za-z0-9_]+)"/g,
    )) {
      names.add(m[1]);
    }
  }
  return names;
}

describe("host functions and capabilities", () => {
  it("requests the capability of every host function the plugin calls", () => {
    const manifest = JSON.parse(
      readFileSync(path.join(ROOT, "manifest.json"), "utf8"),
    );
    const called = calledHostFns();
    expect(called.size).toBeGreaterThan(0);
    const unknown = [...called].filter((n) => !(n in CAPABILITY));
    expect(unknown, `add to CAPABILITY: ${unknown.join(", ")}`).toEqual([]);
    const missing = [...called].filter((n) => {
      const cap = CAPABILITY[n];
      return cap !== null && !manifest.capabilities.includes(cap);
    });
    expect(
      missing,
      `capability not requested for: ${missing.join(", ")}`,
    ).toEqual([]);
  });
});

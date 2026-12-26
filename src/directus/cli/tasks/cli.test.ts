import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse, stringify } from "yaml";
import type { ZodType } from "zod";
import { provisionServiceUsers } from "./provisionServiceUsers.ts";
import { provisionTranslationWorker } from "../provisionTranslationWorker.ts";
import {
  AccessResponseSchema,
  DashboardSchema,
  FlowSchema,
  PolicySchema,
  PresetSchema,
  RecordSchema,
  RoleSchema,
  TranslationSchema,
} from "./shared/models.ts";
import readYamlFiles from "./shared/readYamlFiles.ts";

type Call = {
  method: string;
  path: string;
  url: URL;
  body: Record<string, unknown>;
  rows: Record<string, unknown>[];
  deleteKeys?: string[];
};
type Reply = {
  status?: number;
  data?: unknown;
  errors?: { message: string }[];
};
let requests: Call[] = [];
let handle: (call: Call) => Reply | Promise<Reply> = () => ({ data: [] });
const directory = mkdtempSync(join(tmpdir(), "slk-cli-regression-"));
const root = fileURLToPath(new URL("../", import.meta.url));
const server = createServer(async (request, response) => {
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const text = Buffer.concat(chunks).toString();
    const url = new URL(request.url ?? "/", "http://fixture");
    const payload: unknown = text ? JSON.parse(text) : {};
    const deleteKeys =
      request.method === "DELETE" && Array.isArray(payload) && payload.every((key) => typeof key === "string")
        ? payload
        : undefined;
    const call = {
      method: request.method ?? "GET",
      path: url.pathname,
      url,
      body: Array.isArray(payload) ? {} : RecordSchema.parse(payload),
      rows: Array.isArray(payload) && !deleteKeys ? RecordSchema.array().parse(payload) : [],
      deleteKeys,
    };
    requests.push(call);
    const result = call.path === "/utils/cache/clear" ? { status: 204 } : await handle(call);
    response.writeHead(result.status ?? 200, result.status === 204 ? {} : { "content-type": "application/json" });
    response.end(result.status === 204 ? undefined : JSON.stringify(result));
  } catch (error) {
    response.writeHead(500);
    response.end(JSON.stringify({ errors: [{ message: String(error) }] }));
  }
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
if (!address || typeof address === "string") throw new Error("Missing test server");
const url = `http://127.0.0.1:${address.port}`;
const environment = {
  ...process.env,
  FRONTEND_DIRECTUS_URL: url,
  CLI_DIRECTUS_STATIC_TOKEN: "fixture-token",
  DIRECTUS_URL: url,
  DB_HOST: "",
  DB_DATABASE: "",
  DB_USER: "",
  DB_PASSWORD: "",
  SLK_ENV: "test",
  DIRECTUS_SCHEMA_IMPORT_MAX_ATTEMPTS: "2",
  DIRECTUS_SCHEMA_IMPORT_APPLY_DELAY_MS: "0",
  DIRECTUS_SCHEMA_IMPORT_RETRY_DELAY_MS: "1",
  DIRECTUS_SCHEMA_IMPORT_MAX_RETRY_DELAY_MS: "1",
};
after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(directory, { recursive: true, force: true });
});

async function command(...args: string[]) {
  return runCommand(args);
}
async function runCommand(args: string[], input?: string, entry = join(root, "index.mjs")) {
  const loader = entry.endsWith(".ts") ? ["--import", join(root, "node_modules/tsx/dist/loader.mjs")] : [];
  const child = spawn(process.execPath, [...loader, entry, ...args], {
    cwd: directory,
    env: environment,
    stdio: ["pipe", "pipe", "pipe"],
  });
  child.stdin.end(input);
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += String(chunk);
  });
  child.stderr.on("data", (chunk) => {
    output += String(chunk);
  });
  return new Promise<{ code: number | null; output: string }>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => resolve({ code, output }));
  });
}
function yaml(name: string, data: unknown) {
  const file = join(directory, name);
  writeFileSync(file, stringify(data));
  return file;
}
function folder(name: string) {
  const path = join(directory, name);
  mkdirSync(path, { recursive: true });
  return path;
}
function reset(handler: typeof handle) {
  requests = [];
  handle = handler;
}

test("required folder import creates the YAML folder and preserves an existing folder with the same name", async () => {
  const expected = { id: "93b050e4-c731-44f9-8b5e-8b7d8e3faea6", name: "public" };
  const file = yaml("folders.yaml", [expected]);
  let existing: Record<string, unknown>[] = [];
  reset((call) => {
    if (call.path === "/folders" && call.method === "GET") return { data: existing };
    if (call.path === "/folders" && call.method === "POST") {
      existing.push(call.body);
      return { data: call.body };
    }
    return { status: 500 };
  });
  assert.equal((await command("import:folders", file)).code, 0);
  assert.deepEqual(existing, [expected]);
  assert.equal((await command("import:folders", file)).code, 0);
  assert.equal(requests.filter((call) => call.path === "/folders" && call.method === "POST").length, 1);
  existing = [{ id: "existing-public-folder", name: "public" }];
  assert.equal((await command("import:folders", file)).code, 0);
  assert.equal(requests.filter((call) => call.path === "/folders" && call.method === "POST").length, 1);
  assert.ok(requests.every((call) => !["PATCH", "DELETE"].includes(call.method)));
});

test("required folder import refuses to rename an existing private folder with a conflicting ID", async () => {
  const id = "93b050e4-c731-44f9-8b5e-8b7d8e3faea6";
  reset((call) => ({ data: call.path === "/folders" ? [{ id, name: "private" }] : [] }));
  const result = await command("import:folders", yaml("conflicting-folders.yaml", [{ id, name: "public" }]));
  assert.notEqual(result.code, 0);
  assert.match(result.output, /refusing to rename/);
  assert.ok(requests.every((call) => call.method !== "POST" || call.path === "/utils/cache/clear"));
});

test("homepage migration preserves legacy HTML, existing blocks and editor drafts and is idempotent", async () => {
  let hasBlock = false;
  let drafts: Record<string, unknown>[] = [];
  let exists = true;
  const legacy = "<h1>Existing homepage</h1>";
  const pristine = { id: 1, draft_blocks: null, mutations: [], current_index: -1, base_revision: null };
  reset((call) => {
    if (call.path === "/items/pages") return { data: exists ? [{ id: "homepage", contents: legacy }] : [] };
    if (call.path === "/items/edit_states") return { data: drafts };
    if (call.path === "/items/blocks" && call.method === "GET") return { data: hasBlock ? [{ id: 1 }] : [] };
    if (call.path === "/items/blocks" && call.method === "POST") {
      hasBlock = true;
      return { data: { id: 1, ...call.body } };
    }
    return { status: 500 };
  });
  const seed = async () => {
    const result = await runCommand([], undefined, join(root, "seedHomepage.ts"));
    assert.equal(result.code, 0, result.output);
  };
  for (const state of [
    { id: 1 },
    { ...pristine, draft_blocks: [] },
    { ...pristine, mutations: [{}] },
    { ...pristine, current_index: 0 },
    { ...pristine, base_revision: "authored" },
    { ...pristine, mutations: null },
  ]) {
    drafts = [state];
    await seed();
  }
  drafts = [pristine, { ...pristine, mutations: [{}] }];
  await seed();
  drafts = Array.from({ length: 101 }, () => pristine);
  await seed();
  assert.equal(requests.filter((call) => call.method !== "GET").length, 0);
  drafts = [pristine];
  await seed();
  await seed();
  const writes = requests.filter((call) => call.method !== "GET");
  assert.equal(writes.length, 2);
  assert.equal(writes[0]?.body.bundle, "landing_page");
  assert.equal(writes[0]?.body.entity_uuid, "homepage");
  assert.equal(writes[1]?.path, "/utils/cache/clear");
  assert.ok(!JSON.stringify(writes).includes("contents"), "The original HTML must never be overwritten");
  assert.ok(
    writes.every((call) => call.path !== "/items/edit_states"),
    "Pristine editor placeholders must remain untouched",
  );
  exists = false;
  await seed();
  assert.equal(requests.filter((call) => call.method !== "GET").length, 2);
});

test("homepage rollback removes only its untouched seed and preserves authored content and drafts", async () => {
  let blocks: Record<string, unknown>[] = [];
  let drafts: Record<string, unknown>[] = [];
  reset((call) => {
    if (call.path === "/items/blocks" && call.method === "GET") return { data: blocks };
    if (call.path === "/items/edit_states") return { data: drafts };
    if (call.path === "/items/blocks/12" && call.method === "DELETE") return { status: 204 };
    return { status: 500 };
  });
  const run = () => runCommand([], JSON.stringify({ id: "homepage" }), join(root, "rollbackHomepage.ts"));
  assert.equal((await run()).code, 0);
  const seed = {
    id: 12,
    uuid: "32233232-4056-4b53-92e1-59e4ca3f5a01",
    bundle: "landing_page",
    props: { title: "", subtitle: "" },
    options: {},
    status: "published",
    field_name: "content",
    sort_order: 0,
  };
  for (const changed of [
    { ...seed, props: { title: "Editorial title", subtitle: "" } },
    { ...seed, uuid: "another-block" },
    { ...seed, bundle: "text" },
    { ...seed, options: { layout: "authored" } },
    { ...seed, status: "draft" },
    { ...seed, props: { title: "", subtitle: "", extra: true } },
  ]) {
    blocks = [changed];
    assert.notEqual((await run()).code, 0);
  }
  blocks = [seed, { ...seed, id: 13 }];
  assert.notEqual((await run()).code, 0);
  blocks = [seed];
  drafts = [{ id: 4 }];
  assert.notEqual((await run()).code, 0);
  assert.equal(requests.filter((call) => call.method === "DELETE").length, 0);
  drafts = [{ id: 4, draft_blocks: null, mutations: [], current_index: -1, base_revision: null }];
  assert.equal((await run()).code, 0);
  assert.equal(requests.filter((call) => call.method === "DELETE").length, 1);
  assert.equal(requests.filter((call) => call.path === "/utils/cache/clear").length, 1);
  const invalid = await runCommand([], "{}", join(root, "rollbackHomepage.ts"));
  assert.notEqual(invalid.code, 0);
});

test("historical executable supports help, completion, authentication and nonzero command failures", async () => {
  reset(() => ({ data: { id: "fixture-user" } }));
  const help = await command("--help");
  assert.equal(help.code, 0, help.output);
  for (const name of ["import:all", "export:all", "auth:test", "migrate", "completion"])
    assert.ok(help.output.includes(name));
  assert.equal(requests.length, 0);
  const completion = await command("completion");
  assert.equal(completion.code, 0, completion.output);
  assert.doesNotMatch(completion.output, /injected env/);
  const auth = await command("auth:test");
  assert.equal(auth.code, 0, auth.output);
  assert.ok(requests.some((call) => call.path === "/users/me"));
  assert.notEqual((await command("unknown-command")).code, 0);
});

test("item import reads all existing records, awaits updates, preserves fields and removes only orphans", async () => {
  let updated = false;
  reset(async (call) => {
    if (call.method === "GET") {
      assert.equal(call.url.searchParams.get("limit"), "-1");
      return {
        data: Array.from({ length: 151 }, (_, id) => ({
          id,
          title: `Old ${id}`,
        })),
      };
    }
    if (call.method === "PATCH") {
      await new Promise((resolve) => setTimeout(resolve, 25));
      updated = true;
      assert.equal(call.body.title, "Updated last record");
    }
    if (call.method === "DELETE") {
      assert.ok(updated, "deletion must wait for updates");
      const query = RecordSchema.parse(call.body.query);
      const ids = RecordSchema.parse(RecordSchema.parse(query.filter).id)._in;
      assert.ok(Array.isArray(ids));
      assert.ok(ids.includes(0), "zero is a valid primary key");
      assert.ok(!ids.includes(150), "retain the updated record");
    }
    return { data: { id: 150 } };
  });
  const result = await command(
    "import:items",
    "fixture_items",
    yaml("items.yaml", [{ id: 150, title: "Updated last record" }]),
    "--force",
    "--remove-orphans",
  );
  assert.equal(result.code, 0, result.output);
  assert.ok(updated);
  assert.equal(requests.filter((call) => call.path === "/items/fixture_items" && call.method === "POST").length, 0);
});

test("malformed item YAML and failed writes stop imports before any orphan deletion", async () => {
  reset((call) =>
    call.method === "PATCH" ? { status: 500, errors: [{ message: "fixture update failed" }] } : { data: [{ id: 1 }] },
  );
  const bad = await command(
    "import:items",
    "fixture_items",
    yaml("malformed.yaml", { id: 1 }),
    "--force",
    "--remove-orphans",
  );
  assert.notEqual(bad.code, 0);
  assert.equal(
    requests.filter((call) => ["POST", "PATCH", "DELETE"].includes(call.method) && call.path.startsWith("/items/"))
      .length,
    0,
  );
  const failed = await command(
    "import:items",
    "fixture_items",
    yaml("failed.yaml", [{ id: 1, title: "Changed" }]),
    "--force",
    "--remove-orphans",
  );
  assert.notEqual(failed.code, 0);
  assert.equal(requests.filter((call) => call.method === "DELETE").length, 0);
  assert.notEqual((await command("import:flows", join(directory, "missing-folder"), "--remove-orphans")).code, 0);
  assert.equal(requests.filter((call) => call.method === "DELETE").length, 0);
});

test("flow import scopes duplicate operation keys to their flow and awaits writes before linking edges", async () => {
  const source = folder("flows");
  for (const name of ["A", "B"])
    writeFileSync(
      join(source, name + ".yaml"),
      stringify({
        name,
        operation_key: "start",
        operations: [
          {
            key: "start",
            type: "exec",
            position_x: 0,
            position_y: 0,
            resolve_key: "end",
          },
          { key: "end", type: "exec", position_x: 0, position_y: 0 },
        ],
      }),
    );
  const creations = new Map<string, string>();
  let sequence = 0;
  reset(async (call) => {
    if (call.method === "GET") return { data: [] };
    if (call.path === "/flows") {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { data: { id: `flow-${call.body.name}` } };
    }
    if (call.path === "/operations") {
      await new Promise((resolve) => setTimeout(resolve, 5));
      const id = `op-${++sequence}`;
      creations.set(`${call.body.flow}:${call.body.key}`, id);
      return { data: { id } };
    }
    if (call.path.startsWith("/operations/")) {
      const ownFlow = [...creations].find(([, id]) => call.path.endsWith(id))?.[0].split(":")[0];
      assert.ok(ownFlow);
      if (call.body.resolve) assert.equal(call.body.resolve, creations.get(`${ownFlow}:end`));
    }
    if (call.path.startsWith("/flows/"))
      assert.equal(call.body.operation, creations.get(`${call.path.split("/").pop()}:start`));
    return { data: { id: call.path.split("/").pop() } };
  });
  const result = await command("import:flows", source, "--force");
  assert.equal(result.code, 0, result.output);
  assert.equal(creations.size, 4);
});

test("flow overwrite clears stale edges; malformed references and failed updates are never successful imports", async () => {
  const source = folder("updated-flow");
  writeFileSync(
    join(source, "flow.yaml"),
    stringify({
      name: "A",
      operation_key: "start",
      operations: [{ key: "start", type: "exec", position_x: 0, position_y: 0 }],
    }),
  );
  reset((call) => {
    if (call.method === "GET")
      return {
        data:
          call.path === "/flows"
            ? [{ id: "flow-A", name: "A", operations: ["op-1"] }]
            : [
                {
                  id: "op-1",
                  key: "start",
                  type: "exec",
                  position_x: 0,
                  position_y: 0,
                  flow: "flow-A",
                  resolve: "old",
                },
              ],
      };
    return { data: { id: call.path === "/flows/flow-A" ? "flow-A" : "op-1" } };
  });
  const success = await command("import:flows", source, "--force");
  assert.equal(success.code, 0, success.output);
  assert.ok(
    requests.some(
      (call) => call.path === "/operations/op-1" && call.body.resolve === null && call.body.reject === null,
    ),
  );
  writeFileSync(join(source, "flow.yaml"), stringify({ name: "A", operation_key: "missing", operations: [] }));
  requests = [];
  const malformed = await command("import:flows", source, "--force");
  assert.notEqual(malformed.code, 0);
  assert.equal(requests.filter((call) => call.path !== "/utils/cache/clear" && call.method !== "GET").length, 0);
  writeFileSync(join(source, "flow.yaml"), stringify({ name: "A", operations: [] }));
  writeFileSync(join(source, "flow.yaml"), stringify({ name: "A", operations: [{ key: "start", type: "exec" }] }));
  requests = [];
  assert.notEqual((await command("import:flows", source, "--force")).code, 0);
  assert.equal(requests.filter((call) => call.path !== "/utils/cache/clear" && call.method !== "GET").length, 0);
  writeFileSync(join(source, "flow.yaml"), stringify({ name: "A", operations: [] }));
  reset((call) =>
    call.method === "GET"
      ? {
          data: call.path === "/flows" ? [{ id: "flow-A", name: "A", operations: ["op-1"] }] : [],
        }
      : { status: 500, errors: [{ message: "fixture failure" }] },
  );
  assert.notEqual((await command("import:flows", source, "--force")).code, 0);
});

test("complete export preserves portable configuration while stripping settings secrets and access IDs", async () => {
  const dest = folder("export");
  const data: Record<string, unknown> = {
    "/schema/snapshot": {
      version: 1,
      directus: "11.17.4",
      vendor: "postgres",
      collections: [],
      fields: [],
      relations: [],
    },
    "/policies": [
      { id: "public", name: "Public", admin_access: false, app_access: false, permissions: [] },
      { id: "personal", name: "Personal", permissions: [] },
      {
        id: "policy-1",
        name: "Editor",
        permissions: [],
        admin_access: false,
        app_access: true,
      },
    ],
    "/permissions": [
      {
        id: 1,
        policy: "policy-1",
        collection: "articles",
        action: "read",
        fields: ["*"],
      },
    ],
    "/roles": [
      { id: "role-1", name: "Contributor", parent: null },
      { id: "role-2", name: "Editor", parent: "role-1" },
    ],
    "/access": [
      { id: "a", role: "role-1", user: null, policy: "policy-1" },
      { id: "b", role: null, user: null, policy: { id: "public" } },
      { id: "c", role: null, user: { id: "person" }, policy: "personal" },
    ],
    "/flows": [{ id: "flow-1", name: "Flow", operation: "op-1", operations: ["op-1"] }],
    "/operations": [
      {
        id: "op-1",
        key: "start",
        type: "exec",
        position_x: 0,
        position_y: 0,
        flow: "flow-1",
        options: {},
      },
    ],
    "/presets": [{ id: 1, user: null, role: null, collection: "articles" }],
    "/translations": [{ id: "translation-1", language: "de-DE", key: "demo", value: "Example" }],
    "/settings": {
      project_name: "Example",
      mapbox_key: "fixture-private-one",
      future_api_key: "fixture-private-two",
    },
    "/dashboards": [{ id: "dashboard-1", name: "Dashboard", panels: ["panel-1"] }],
    "/panels": [
      {
        id: "panel-1",
        dashboard: "dashboard-1",
        type: "text",
        position_x: 0,
        position_y: 0,
        width: 12,
        height: 8,
        name: "Text",
      },
    ],
  };
  reset((call) => ({ data: data[call.path] ?? [] }));
  const result = await command("export:all", dest, "--force", "--clear");
  assert.equal(result.code, 0, result.output);
  const repeated = await command("export:all", dest, "--force", "--clear");
  assert.equal(
    repeated.code,
    0,
    "repeated exports must work with existing destination directories: " + repeated.output,
  );
  const roles = join(dest, "roles");
  const publicRole = RecordSchema.parse(parse(readFileSync(join(roles, "public.yaml"), "utf8")));
  assert.deepEqual(publicRole.policies, ["Public"]);
  assert.equal(requests.find((call) => call.path === "/access")?.url.searchParams.get("filter[user][_null]"), "true");
  const contributor = RecordSchema.parse(parse(readFileSync(join(roles, "Contributor.yaml"), "utf8")));
  assert.deepEqual(contributor.policies, ["Editor"]);
  assert.deepEqual(contributor.children, ["Editor"]);
  const editor = RecordSchema.parse(parse(readFileSync(join(roles, "Editor.yaml"), "utf8")));
  assert.equal(editor.policies, undefined, "a similar policy name must never invent an assignment");
  assert.equal(editor.parent, "Contributor");
  const settings = readFileSync(join(dest, "settings/settings.yaml"), "utf8");
  assert.ok(!settings.includes("fixture-private"));
  const flow = RecordSchema.parse(parse(readFileSync(join(dest, "flows/Flow.yaml"), "utf8")));
  assert.equal(flow.operation_key, "start");
  for (const name of ["schema", "policies", "roles", "flows", "presets", "translations", "settings", "dashboards"])
    assert.ok(readdirSync(join(dest, name)).length > 0, name);
});

test("access targets must be explicit, unambiguous and addressable", () => {
  for (const row of [
    { id: "a", role: null },
    { id: "b", user: null },
    { id: "c", role: "role-1", user: "person" },
    { id: "d", role: null, user: "" },
    { role: null, user: null },
  ]) {
    assert.equal(AccessResponseSchema.safeParse({ data: [{ ...row, policy: "p" }] }).success, false);
  }
});

test("Public import scopes both targets and ignores personal and named links even on an unfiltered response", async () => {
  const source = folder("public-only");
  writeFileSync(join(source, "public.yaml"), stringify({ name: "Public", policies: ["Public"] }));
  const links = [
    { id: "private", role: null, user: "person", policy: "duty" },
    { id: "same", role: null, user: "person", policy: "published" },
    { id: "named", role: { id: "role-1" }, user: null, policy: "duty" },
    { id: "retired", role: null, user: null, policy: "old" },
  ];
  reset((call) => {
    if (call.path === "/policies") return { data: [{ id: "published", name: "Public" }] };
    if (call.path === "/access" && call.method === "GET") return { data: links };
    return { data: [] };
  });
  const result = await command("import:roles", source, "--force");
  assert.equal(result.code, 0, result.output);
  const query = requests.find((call) => call.path === "/access")?.url.searchParams;
  assert.equal(query?.get("filter[role][_null]"), "true");
  assert.equal(query?.get("filter[user][_null]"), "true");
  assert.equal(query?.get("fields"), "id,role,user,policy");
  assert.deepEqual(
    requests.filter((c) => c.path.startsWith("/access") && c.method !== "GET").map((c) => [c.method, c.path, c.body]),
    [
      ["POST", "/access", { role: null, policy: "published" }],
      ["DELETE", "/access/retired", {}],
    ],
  );
});

test("role export never synthesizes public access from a personal grant or a reserved role filename", async () => {
  const dest = folder("export-personal");
  const roles: { id: string; name: string }[] = [];
  const access: { id: string; role: null; user: string | null; policy: string }[] = [
    { id: "a", role: null, user: "person", policy: "duty" },
  ];
  reset((call) => ({
    data:
      call.path === "/policies"
        ? [
            { id: "duty", name: "Duty" },
            { id: "public", name: "Public" },
          ]
        : call.path === "/access"
          ? access
          : roles,
  }));
  const exported = await command("export:roles", dest, "--force");
  assert.notEqual(exported.code, 0);
  assert.match(exported.output, /Unexpected Public role policies/);
  assert.deepEqual(readdirSync(dest), []);
  access.push({ id: "public", user: null, role: null, policy: "public" });
  roles.push({ id: "role-1", name: "public" });
  assert.notEqual((await command("export:roles", dest, "--force")).code, 0);
  roles.pop();
  access.push({ id: "b", role: null, user: null, policy: "duty" });
  assert.notEqual((await command("export:roles", dest, "--force")).code, 0);
  assert.deepEqual(readdirSync(dest), []);
});

test("all role import paths refuse a contaminated Public definition before writing", async () => {
  const src = folder("contaminated");
  const roles = join(src, "roles");
  mkdirSync(roles);
  writeFileSync(join(roles, "public.yaml"), stringify({ name: "Public", policies: ["Public", "Duty"] }));
  reset(() => ({ data: [] }));
  for (const task of ["import:roles", "import:roles-and-policies", "import:all"]) {
    const result = await command(task, task === "import:roles" ? roles : src, "--force");
    assert.notEqual(result.code, 0);
    assert.match(result.output, /Unexpected Public role policies/);
  }
  assert.ok(requests.every((call) => call.method === "GET" || call.path === "/utils/cache/clear"));
});

test("complete imports require an explicit Public role before any configuration writes", async () => {
  const src = folder("missing-public");
  const roles = join(src, "roles");
  mkdirSync(roles);
  mkdirSync(join(src, "policies"));
  writeFileSync(join(roles, "local.yaml"), stringify({ name: "Local" }));
  reset(() => ({ data: [] }));
  for (const [commandName, source] of [
    ["import:all", src],
    ["import:roles-and-policies", src],
    ["import:roles", roles],
  ] as const) {
    const result = await command(commandName, source, "--remove-orphans");
    assert.notEqual(result.code, 0);
    assert.match(result.output, /Missing Public role definition/);
  }
  writeFileSync(join(roles, "public.yaml"), stringify({ name: "Public", policies: ["Public"] }));
  for (const policy of [
    undefined,
    { name: "Public" },
    { name: "Public", admin_access: true, app_access: false },
    { name: "Public", admin_access: false, app_access: true },
  ]) {
    if (policy) writeFileSync(join(src, "policies/public.yaml"), stringify(policy));
    const result = await command("import:all", src, "--force");
    assert.notEqual(result.code, 0);
    assert.match(result.output, /Missing or privileged Public policy/);
  }
  assert.ok(requests.every((call) => call.path === "/utils/cache/clear"));
});

test("duplicate named roles and policies in nested YAML stop every affected import before writes", async () => {
  for (const kind of ["role", "policy"]) {
    const src = folder("duplicate-" + kind);
    const dir = join(src, kind === "role" ? "roles" : "policies");
    for (const part of ["roles", "policies"]) mkdirSync(join(src, part));
    writeFileSync(join(src, "roles/public.yaml"), stringify({ name: "Public", policies: ["Public"] }));
    mkdirSync(join(dir, "nested"));
    writeFileSync(join(dir, "one.yaml"), stringify({ name: "Editor" }));
    writeFileSync(join(dir, "nested/two.yaml"), stringify({ name: "Editor", description: "Another definition" }));
    reset(() => ({ data: [] }));
    for (const task of [
      kind === "role" ? "import:roles" : "import:policies",
      "import:roles-and-policies",
      "import:all",
    ]) {
      const result = await command(
        task,
        task === "import:all" || task === "import:roles-and-policies" ? src : dir,
        "--force",
      );
      assert.notEqual(result.code, 0);
      assert.match(result.output, new RegExp("Duplicate Directus " + kind + " names"));
    }
    assert.ok(requests.every((call) => call.path === "/utils/cache/clear"));
  }
});

test("ambiguous Public policy IDs cannot be exported or assigned by name", async () => {
  const src = folder("ambiguous-public-policy");
  writeFileSync(join(src, "public.yaml"), stringify({ name: "Public", policies: ["Public"] }));
  reset((call) => ({
    data:
      call.path === "/policies"
        ? [
            { id: "p", name: "Public" },
            { id: "private", name: "Public" },
          ]
        : [],
  }));
  for (const task of ["import:roles", "export:roles"]) {
    const result = await command(task, src, "--force");
    assert.notEqual(result.code, 0);
    assert.match(result.output, /Duplicate Directus policy names/);
  }
  assert.ok(requests.every((call) => call.path !== "/access"));
});

test("orphan removal refuses to cascade through a personal grant before replacing policy permissions", async () => {
  const src = folder("orphaned-user-policy");
  writeFileSync(join(src, "public.yaml"), stringify({ name: "Public" }));
  reset((call) => {
    if (call.path === "/policies")
      return {
        data: [
          { id: "p", name: "Public" },
          { id: "private", name: "Duty" },
        ],
      };
    if (call.path === "/access") {
      assert.equal(call.url.searchParams.get("filter[user][_nnull]"), "true");
      return { data: [{ id: "a", user: "person", role: null, policy: "private" }] };
    }
    return { data: [] };
  });
  const result = await command("import:policies", src, "--force", "--remove-orphans");
  assert.notEqual(result.code, 0);
  assert.match(result.output, /assigned directly to a user/);
  assert.ok(requests.every((call) => call.method === "GET" || call.path === "/utils/cache/clear"));
});

test("role imports reject unresolved policies and HTTP failures instead of losing existing assignments", async () => {
  const source = folder("roles");
  writeFileSync(join(source, "role.yaml"), stringify({ name: "Contributor", policies: ["Editor"] }));
  reset((call) => ({
    data: call.path === "/roles" ? [{ id: "role-1", name: "Contributor" }] : [],
  }));
  assert.notEqual((await command("import:roles", source, "--force")).code, 0);
  assert.equal(requests.filter((call) => call.path === "/access" || call.path.startsWith("/access/")).length, 0);
  reset((call) => {
    if (call.path === "/roles") return { data: [{ id: "role-1", name: "Contributor" }] };
    if (call.path === "/policies") return { data: [{ id: "policy-1", name: "Editor" }] };
    if (call.method === "GET" && call.path === "/access")
      return { data: [{ id: "old", role: "role-1", user: null, policy: "old-policy" }] };
    return { status: 500, errors: [{ message: "fixture attachment failed" }] };
  });
  assert.notEqual((await command("import:roles", source, "--force")).code, 0);
  assert.equal(requests.filter((call) => call.method === "DELETE").length, 0);
});

test("collection snapshots include Directus 11.17.4 metadata for repeat imports", () => {
  // Directus treats a leading deletion in a collection diff as dropping the
  // entire collection, even when only a nested metadata key was omitted.
  const collections = readYamlFiles(join(root, "../schema/collections"), RecordSchema);
  const keys = [
    "accountability",
    "archive_app_filter",
    "archive_field",
    "archive_value",
    "collapse",
    "collection",
    "color",
    "display_template",
    "group",
    "hidden",
    "icon",
    "item_duplication_fields",
    "note",
    "preview_url",
    "singleton",
    "sort",
    "sort_field",
    "translations",
    "unarchive_value",
    "versioning",
  ];
  for (const collection of collections) {
    const meta = RecordSchema.parse(collection.meta);
    for (const key of keys) assert.ok(Object.hasOwn(meta, key), `${collection.collection} is missing meta.${key}`);
  }
});

test("schema imports retry transient failures and skip apply for an unchanged snapshot", async () => {
  const source = folder("schema");
  yaml("schema/header.yaml", {
    version: 1,
    directus: "11.17.4",
    vendor: "postgres",
  });
  for (const name of ["collections", "fields", "relations"]) mkdirSync(join(source, name));
  let diffCalls = 0;
  reset((call) =>
    call.path === "/schema/diff" && ++diffCalls === 1
      ? { status: 503, errors: [{ message: "retry fixture" }] }
      : { status: 204 },
  );
  const result = await command("import:schema", source);
  assert.equal(result.code, 0, result.output);
  assert.equal(diffCalls, 2);
  assert.equal(requests.filter((call) => call.path === "/schema/apply").length, 0);
});

test("policy creation precedes permission writes and import-all stops on a policy failure", async () => {
  const source = folder("policy-config");
  for (const name of [
    "schema/collections",
    "schema/fields",
    "schema/relations",
    "policies",
    "roles",
    "flows",
    "presets",
    "translations",
    "settings",
    "dashboards",
    "contents",
  ])
    mkdirSync(join(source, name), { recursive: true });
  writeFileSync(join(source, "schema/header.yaml"), stringify({ version: 1, directus: "11.17.4", vendor: "postgres" }));
  writeFileSync(join(source, "contents/directus_folders.yaml"), "[]\n");
  writeFileSync(
    join(source, "policies/editor.yaml"),
    stringify({
      name: "Editor",
      permissions: [{ collection: "articles", action: "read", fields: ["*"] }],
    }),
  );
  writeFileSync(join(source, "roles/public.yaml"), stringify({ name: "Public", policies: ["Public"] }));
  writeFileSync(
    join(source, "policies/public.yaml"),
    stringify({ name: "Public", admin_access: false, app_access: false }),
  );
  let created = false;
  let permissionWrites = 0;
  reset((call) => {
    if (call.path === "/policies" && call.method === "GET")
      return { data: [{ id: "public", name: "Public" }, ...(created ? [{ id: "policy-1", name: "Editor" }] : [])] };
    if (call.path === "/policies" && call.method === "POST") {
      assert.equal(call.rows[0]?.name, "Editor");
      created = true;
      return { data: [{ id: "policy-1", name: "Editor" }] };
    }
    if (call.path === "/permissions" && call.method === "POST") {
      assert.ok(created);
      assert.equal(call.rows[0]?.policy, "policy-1");
      permissionWrites++;
    }
    return { data: [] };
  });
  const result = await command("import:policies", join(source, "policies"), "--force");
  assert.equal(result.code, 0, result.output);
  assert.equal(permissionWrites, 1);
  reset((call) =>
    call.path === "/schema/diff"
      ? { status: 204 }
      : call.path === "/policies" && call.method === "POST"
        ? { status: 500, errors: [{ message: "fixture policy failure" }] }
        : { data: [] },
  );
  const failure = await command("import:all", source, "--force");
  assert.notEqual(failure.code, 0);
  assert.match(failure.output, /fixture policy failure/);
  assert.equal(
    requests.filter((call) => ["/roles", "/flows", "/settings", "/dashboards"].includes(call.path)).length,
    0,
  );
});

test("role attachment synchronization persists exact policies and never updates user assignments", async () => {
  const source = folder("successful-roles");
  writeFileSync(join(source, "role.yaml"), stringify({ name: "Contributor", policies: ["Editor"] }));
  reset((call) => {
    if (call.path === "/roles") return { data: [{ id: "role-1", name: "Contributor" }] };
    if (call.path === "/policies") return { data: [{ id: "policy-1", name: "Editor" }] };
    if (call.method === "GET" && call.path === "/access")
      return { data: [{ id: "old", role: "role-1", user: null, policy: "old-policy" }] };
    if (call.method === "POST" && call.path === "/access") {
      assert.deepEqual(call.body, { role: "role-1", policy: "policy-1" });
      return { data: { id: "new" } };
    }
    if (call.method === "DELETE") return { status: 204 };
    return { data: [] };
  });
  const result = await command("import:roles", source, "--force");
  assert.equal(result.code, 0, result.output);
  const additions = requests.findIndex((call) => call.path === "/access" && call.method === "POST");
  const removals = requests.findIndex((call) => call.path === "/access/old" && call.method === "DELETE");
  assert.ok(additions >= 0 && removals > additions);
  assert.equal(requests.filter((call) => call.path.startsWith("/users")).length, 0);
});

test("role imports resolve parents after creating every role, regardless of file order", async () => {
  const source = folder("parent-roles");
  writeFileSync(join(source, "a-child.yaml"), stringify({ name: "Child", parent: "Parent" }));
  writeFileSync(join(source, "z-parent.yaml"), stringify({ name: "Parent" }));
  const roles: Record<string, unknown>[] = [];
  reset((call) => {
    if (call.path === "/roles" && call.method === "GET") return { data: roles };
    if (call.path === "/roles" && call.method === "POST") {
      for (const row of call.rows) {
        assert.equal(row.parent, undefined);
        roles.push({ ...row, id: `role-${row.name}` });
      }
      return { data: roles };
    }
    if (call.path === "/roles/role-Child" && call.method === "PATCH") {
      assert.equal(roles.length, 2);
      assert.deepEqual(call.body, { parent: "role-Parent" });
      return { data: { ...roles[0], parent: "role-Parent" } };
    }
    return { data: [] };
  });
  const result = await command("import:roles", source, "--force");
  assert.equal(result.code, 0, result.output);
  assert.equal(requests.filter((call) => call.method === "PATCH").length, 1);
  assert.equal(requests.filter((call) => call.path.startsWith("/users")).length, 0);
});

test("service-user provisioning uses valid owned-domain emails and reuses raw or concealed tokens without writes", async () => {
  const users: Record<string, unknown>[] = [];
  let concealed = false;
  reset((call) => {
    if (call.method === "GET" && call.path === "/roles") {
      const filter = RecordSchema.parse(JSON.parse(call.url.searchParams.get("filter") ?? "{}"));
      const name = RecordSchema.parse(filter.name)._eq;
      assert.ok(["Frontend-Server", "Frontend-Public", "Frontend-Preview"].includes(String(name)));
      return { data: [{ id: `role-${name}` }] };
    }
    assert.equal(call.path, "/users");
    if (call.method === "GET") {
      const filter = RecordSchema.parse(JSON.parse(call.url.searchParams.get("filter") ?? "{}"));
      return {
        data: users
          .filter((user) => user.email === RecordSchema.parse(filter.email)._eq)
          .map((user) => (concealed ? { ...user, token: "**********" } : user)),
      };
    }
    assert.equal(call.method, "POST");
    assert.match(String(call.body.token), /^[a-f0-9]{64}$/);
    assert.match(
      String(call.body.email),
      /^frontend-(server|public|preview)@stadt-land-klima\.de$/,
      "service identities need the owned public domain accepted by Directus email validation",
    );
    assert.ok(
      ["role-Frontend-Server", "role-Frontend-Public", "role-Frontend-Preview"].includes(String(call.body.role)),
    );
    const user = { id: `fixture-user-${users.length}`, ...call.body };
    users.push(user);
    return { data: user };
  });
  const result = await provisionServiceUsers(url, "fixture-token");
  assert.equal(Object.keys(result).length, 3);
  assert.equal(requests.filter((call) => call.path === "/users" && call.method === "POST").length, 3);
  assert.deepEqual(await provisionServiceUsers(url, "fixture-token"), result);
  assert.equal(requests.filter((call) => call.method !== "GET").length, 3, "second run must make no writes");
  concealed = true;
  await assert.rejects(provisionServiceUsers(url, "fixture-token"), /review it explicitly/);
  const recovered = await provisionServiceUsers(url, "fixture-token", async ({ id, role, email }) => {
    const user = users.find((entry) => entry.id === id && entry.role === role && entry.email === email);
    assert.ok(user, "stored-token lookup must be bound to the checked identity");
    return String(user.token);
  });
  assert.deepEqual(recovered, result);
  await assert.rejects(
    provisionServiceUsers(url, "fixture-token", async () => "weak"),
    /review it explicitly/,
  );
  assert.equal(
    requests.filter((call) => call.method !== "GET").length,
    3,
    "concealed tokens must never cause replacement writes",
  );
  reset(() => ({ data: [{ id: "ambiguous-one" }, { id: "ambiguous-two" }] }));
  await assert.rejects(provisionServiceUsers(url, "fixture-token"), /not uniquely found/);
  assert.equal(requests.filter((call) => call.method !== "GET").length, 0);
});

test("translation deployment creates the missing restricted identity with its configured token and reuses it", async () => {
  const configured = "c".repeat(64);
  let user: Record<string, unknown> | undefined;
  let roleOverrides: Record<string, unknown> = {};
  let directPolicies: string[] = [];
  reset((call) => {
    if (call.path === "/roles")
      return {
        data: [
          {
            id: "translation-role",
            parent: null,
            policies: [
              {
                policy: {
                  id: "translation-policy",
                  name: "Content-Translation-Worker",
                  admin_access: false,
                  app_access: false,
                  permissions: [],
                },
              },
            ],
            ...roleOverrides,
          },
        ],
      };
    assert.equal(call.path, "/users");
    if (call.method === "GET") return { data: user ? [{ ...user, policies: directPolicies }] : [] };
    assert.equal(call.method, "POST");
    assert.equal(call.body.token, configured);
    assert.equal(call.body.email, "content-translation-worker@stadt-land-klima.de");
    user = { id: "translation-user", ...call.body };
    return { data: user };
  });
  const stored = { read: async () => configured, close: async () => {} };
  const created = await provisionTranslationWorker(url, "fixture-token", stored, configured);
  assert.deepEqual(created, { CONTENT_TRANSLATION_WORKER_TOKEN: configured });
  assert.deepEqual(await provisionTranslationWorker(url, "fixture-token", stored, "d".repeat(64)), created);
  assert.equal(requests.filter((call) => call.method !== "GET").length, 1, "redeploy must never rotate the account");
  for (const unsafe of [
    { parent: "administrator" },
    { policies: [] },
    {
      policies: [
        { policy: { name: "Content-Translation-Worker", admin_access: true, app_access: false, permissions: [] } },
      ],
    },
    {
      policies: [
        {
          policy: {
            name: "Content-Translation-Worker",
            admin_access: false,
            app_access: false,
            permissions: [{ id: "extra-access" }],
          },
        },
      ],
    },
  ]) {
    roleOverrides = unsafe;
    await assert.rejects(provisionTranslationWorker(url, "fixture-token", stored, configured), /restricted policy/);
  }
  roleOverrides = {};
  directPolicies = ["administrator-policy"];
  await assert.rejects(provisionTranslationWorker(url, "fixture-token", stored, configured), /direct policies/);
  directPolicies = [];
  await assert.rejects(provisionTranslationWorker(url, "fixture-token", stored, "weak"), /64 lowercase/);
  assert.equal(requests.filter((call) => call.method !== "GET").length, 1);
});

test("service-user provisioning rejects conflicting, disabled or weak existing identities before any writes", async () => {
  for (const override of [
    { role: "administrator" },
    { status: "suspended" },
    { token: "weak" },
    { role: "administrator", token: "**********" },
  ]) {
    reset((call) => {
      if (call.path === "/roles") {
        const filter = RecordSchema.parse(JSON.parse(call.url.searchParams.get("filter") ?? "{}"));
        return { data: [{ id: `role-${RecordSchema.parse(filter.name)._eq}` }] };
      }
      assert.equal(call.method, "GET");
      const filter = RecordSchema.parse(JSON.parse(call.url.searchParams.get("filter") ?? "{}"));
      return {
        data:
          RecordSchema.parse(filter.email)._eq === "frontend-preview@stadt-land-klima.de"
            ? [{ id: "existing", role: "role-Frontend-Preview", status: "active", token: "a".repeat(64), ...override }]
            : [],
      };
    });
    let lookups = 0;
    await assert.rejects(
      provisionServiceUsers(url, "fixture-token", async () => {
        lookups++;
        return "a".repeat(64);
      }),
      /review it explicitly/,
    );
    assert.equal(
      lookups,
      0,
      "invalid identity metadata and weak unmasked tokens must never invoke stored-token recovery",
    );
    assert.equal(requests.filter((call) => call.method !== "GET").length, 0);
  }
});

test("checked-in administrative YAML matches the maintained import contracts", () => {
  const source = fileURLToPath(new URL("../../", import.meta.url));
  const schemas: Record<string, ZodType> = {
    policies: PolicySchema,
    roles: RoleSchema,
    flows: FlowSchema,
    dashboards: DashboardSchema,
    presets: PresetSchema,
    translations: TranslationSchema,
  };
  for (const [directory, schema] of Object.entries(schemas))
    assert.ok(readYamlFiles(join(source, directory), schema).length > 0, directory);
});

test("translation import matches by language and key for creates, updates and orphan cleanup", async () => {
  const source = folder("translation-index");
  for (const [language, value] of [
    ["de-DE", "Neu"],
    ["en-US", "Keep"],
    ["it-IT", "Nuovo"],
  ] as const) {
    writeFileSync(join(source, `demo.${language}.yaml`), stringify({ language, key: "demo", value }));
  }
  reset((call) => ({
    data:
      call.method === "GET"
        ? [
            { id: "de", language: "de-DE", key: "demo", value: "Alt" },
            { id: "en", language: "en-US", key: "demo", value: "Keep" },
            { id: "orphan", language: "it-IT", key: "old", value: "Vecchio" },
          ]
        : [],
  }));
  const result = await command("import:translations", source, "--force", "--remove-orphans");
  assert.equal(result.code, 0, result.output);
  const writes = requests.filter((call) => call.path === "/translations" && call.method !== "GET");
  assert.deepEqual(
    writes.map((call) => call.method),
    ["POST", "PATCH", "DELETE"],
  );
  assert.deepEqual(writes[0]?.rows, [{ language: "it-IT", key: "demo", value: "Nuovo" }]);
  assert.deepEqual(writes[1]?.rows, [{ id: "de", value: "Neu" }]);
  assert.deepEqual(writes[2]?.deleteKeys, ["orphan"]);
});

test("translation export rejects unsafe language path segments before creating files", async () => {
  reset(() => ({ data: [{ id: "fixture", language: "../outside", key: "example", value: "Example" }] }));
  const result = await command("export:translations", join(directory, "safe-translation-export"), "--force");
  assert.notEqual(result.code, 0);
  assert.match(result.output, /safe path segment/);
});

test("rating migration uses paged SDK reads and snapshot-filtered updates; failed copies never draft sources", async () => {
  for (const failure of ["none", "upstream", "conflict"]) {
    const source = {
      id: "source",
      localteam_id: "team",
      assessment_draft: null,
      status: "published",
      internal_note: "Research",
      current_progress: "Umgesetzt",
      source: "https://example.org/evidence",
      applicable: true,
      why_not_applicable: null,
      rating: "1",
    };
    const target = {
      ...source,
      id: "target",
      status: "draft",
      internal_note: null,
      current_progress: null,
      source: null,
      rating: null,
    };
    reset((call) => {
      if (call.method === "GET") {
        const offset = Number(call.url.searchParams.get("offset"));
        assert.equal(call.url.searchParams.get("limit"), "100");
        assert.equal(call.url.searchParams.get("sort"), "id");
        if (offset) return { data: [] };
        if (call.path === "/items/measure_catalog")
          return {
            data: [
              { id: "old", name: "beta" },
              { id: "new", name: "v1" },
            ],
          };
        const filter = call.url.searchParams.get("filter") ?? "";
        if (call.path === "/items/measures") {
          const old = filter.includes('"old"');
          return { data: [{ id: old ? "old-measure" : "new-measure", measure_id: "1.1", must_be_rated_again: false }] };
        }
        return { data: [filter.includes("old-measure") ? source : target] };
      }
      assert.equal(call.method, "PATCH");
      assert.equal(call.path, "/items/ratings_measures");
      const payload = call.body;
      const data = RecordSchema.parse(payload.data);
      const query = RecordSchema.parse(payload.query);
      const conditions = RecordSchema.parse(query.filter)._and;
      assert.ok(Array.isArray(conditions));
      const isTarget = JSON.stringify(conditions).includes('"target"');
      const snapshot = isTarget ? target : source;
      assert.deepEqual(
        conditions,
        Object.entries(snapshot).map(([key, value]) => ({
          [key]: value === null ? { _null: true } : { _eq: value },
        })),
      );
      if (isTarget) {
        assert.equal(data.current_progress, "Umgesetzt");
        assert.equal(data.source, source.source);
        if (failure === "upstream") return { status: 500, errors: [{ message: "private provider credential" }] };
        if (failure === "conflict") return { data: [] };
      } else assert.deepEqual(data, { status: "draft" });
      return { data: [{ id: snapshot.id }] };
    });
    const result = await runCommand(["migrate", "beta", "v1"], "yes\n");
    assert.equal(result.code === 0, failure === "none", result.output);
    assert.doesNotMatch(result.output, /private provider credential/);
    assert.equal(requests.filter((call) => call.method === "PATCH").length, failure === "none" ? 2 : 1);
  }
});

test("donation seed is repeatable and protects existing, archived and edited pages", async () => {
  let page: Record<string, unknown> | undefined;
  let block: Record<string, unknown> | undefined;
  let draft = false;
  reset((call) => {
    if (call.path === "/items/pages") {
      if (call.method === "POST") {
        page = call.body;
        return { data: page };
      }
      return { data: page ? [page] : [] };
    }
    if (call.path === "/items/blocks") {
      if (call.method === "POST") {
        block = call.body;
        return { data: { ...block, id: 1 } };
      }
      return { data: block ? [block] : [] };
    }
    if (call.path === "/items/edit_states") return { data: draft ? [{ id: 1 }] : [] };
    return { status: 500 };
  });
  const seed = async () => {
    const result = await runCommand([], undefined, join(root, "seedDonationPage.ts"));
    assert.equal(result.code, 0, result.output);
  };
  await seed();
  assert.equal(page?.slug, "spenden");
  assert.equal(page?.content_source, "blokkli");
  assert.equal(block?.entity_uuid, page?.id);
  assert.equal(block?.bundle, "donation_page");
  await seed();
  block = undefined;
  draft = true;
  await seed();
  draft = false;
  page = { ...page, status: "archived" };
  await seed();
  page = { id: "different", slug: "spenden", status: "published", content_source: "blokkli" };
  await seed();
  assert.equal(requests.filter((call) => call.method === "POST" && call.path.startsWith("/items/")).length, 2);
});

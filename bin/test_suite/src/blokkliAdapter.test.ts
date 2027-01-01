import { loggingModule } from "./lib/loggingModules.js";
import { webcrypto } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";
const frontend = createRequire(new URL("../../../src/frontend/package.json", import.meta.url));

type Block = {
  uuid: string;
  bundle: string;
  isVisible?: boolean;
  props?: Record<string, any>;
  options?: Record<string, any>;
};
type Command = {
  operation: string;
  collection?: string;
  id?: string | number;
  data?: any;
  query?: any;
  path?: string;
  body?: string;
};
type PermissionMap = Record<string, Record<string, { access: string }>>;

// Exercise the actual adapter in isolation from Nuxt and Directus. Only the
// session, SDK transport and browser storage are replaced; mutations, state
// mapping, draft recovery and publication all run the production implementation.
function loadModule(path: string, dependencies: Record<string, unknown>, globals: Record<string, unknown> = {}) {
  const module = { exports: {} as Record<string, any> };
  const source = readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("import.meta.client", "true");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  runInNewContext(
    compiled.outputText,
    {
      module,
      exports: module.exports,
      require: (id: string) => {
        const logging = loggingModule(id);
        if (logging && !(id in dependencies)) return logging;
        assert.ok(id in dependencies, `Unexpected dependency: ${id}`);
        return dependencies[id];
      },
      ...globals,
    },
    { filename: path },
  );
  return module.exports;
}

const domain = loadModule("../../../src/frontend/shared/domain.ts", {});
const editorBlocks = loadModule("../../../src/frontend/shared/editorBlocks.ts", {}, { crypto: webcrypto });
const editorContracts = loadModule("../../../src/frontend/shared/contracts/editor.ts", {
  zod: frontend("zod"),
  "../editorBlocks": editorBlocks,
});
const requestErrors = loadModule("../../../src/frontend/shared/requestError.ts", {});
const persistence = loadModule("../../../src/frontend/shared/blokkliPersistence.ts", {
  "./editorBlocks": editorBlocks,
});
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));

function createHarness(
  options: {
    storage?: Map<string, string>;
    loseSaveResponse?: boolean;
    rejectSave?: boolean;
    blocks?: Block[];
    authenticated?: boolean;
    permissions?: PermissionMap;
    draft?: Record<string, any>;
  } = {},
) {
  const authenticated = options.authenticated !== false;
  let permissions =
    options.permissions ??
    Object.fromEntries(
      ["blocks", "edit_states", "library_items"].map((collection) => [
        collection,
        Object.fromEntries(["create", "read", "update", "delete"].map((action) => [action, { access: "full" }])),
      ]),
    );
  const authState = { value: authenticated };
  const currentUser = { value: authenticated ? { id: "editor-id", first_name: "Test", last_name: "Editor" } : null };
  const requests: Command[] = [];
  const storage = options.storage ?? new Map<string, string>();
  let timer: (() => void) | undefined;
  const pageData = { data: { value: [] as Block[] } };
  let liveBlocks = plain(options.blocks ?? []);
  let draft = options.draft;
  let publishError: { status: number } | undefined;
  let libraryItems: Record<string, any>[] = [];
  const client = {
    async request(command: Command) {
      requests.push(plain(command));
      if (command.path === "/permissions/me") return permissions;
      if (command.path?.startsWith("/blokkli-persistence/state"))
        return { blocks: liveBlocks, revision: "initial-revision" };
      if (command.path === "/blokkli-persistence/publish") {
        if (publishError) throw publishError;
        draft = undefined;
        liveBlocks = JSON.parse(command.body!).blocks;
        return { blocks: plain(liveBlocks), revision: "published-revision" };
      }
      if (command.collection === "edit_states" && command.operation === "readItems") return draft ? [plain(draft)] : [];
      if (command.path === "/blokkli-persistence/draft") {
        const input = JSON.parse(command.body!);
        if (input.action === "discard") {
          draft = undefined;
          return { id: null };
        }
        if (input.action === "claim")
          return (draft = {
            ...draft,
            draft_revision: randomUUID(),
            draft_save_id: null,
            owner: "editor-id",
            owner_name: input.ownerName,
          });
        if (options.rejectSave || input.draftRevision !== (draft?.draft_revision ?? null)) throw { status: 409 };
        draft = {
          id: draft?.id ?? 1,
          draft_save_id: input.saveId,
          date_updated: new Date().toISOString(),
          draft_revision: randomUUID(),
          owner: "editor-id",
          owner_name: input.ownerName,
          current_index: input.currentIndex,
          mutations: input.mutations,
          draft_blocks: input.blocks,
          base_revision: input.baseRevision,
        };
        if (options.loseSaveResponse) throw { status: 502 };
        return draft;
      }
      if (command.collection === "library_items") {
        if (command.operation === "createItem") {
          libraryItems.push(command.data);
          return command.data;
        }
        return libraryItems;
      }
      if (command.operation === "readFiles")
        return Array.from({ length: 25 }, (_, index) => ({ id: `image-${index}`, title: `Image ${index}` }));
      throw new Error(`Unexpected command: ${JSON.stringify(command)}`);
    },
  };
  const sdk = Object.fromEntries(
    ["readItems", "readFiles", "createItem", "updateItem", "deleteItem"].map((operation) => [
      operation,
      (...args: any[]) =>
        operation === "readFiles"
          ? { operation, query: args[0] }
          : {
              operation,
              collection: args[0],
              ...(operation === "readItems"
                ? { query: args[1] }
                : operation === "createItem"
                  ? { data: args[1] }
                  : { id: args[1], data: args[2] }),
            },
    ]),
  );
  const adapterModule = loadModule(
    "../../../src/frontend/app/blokkli.editAdapter.ts",
    {
      zod: frontend("zod"),
      "~/shared/domain": domain,
      "~/shared/editorBlocks": editorBlocks,
      "~/shared/contracts/editor": editorContracts,
      "~/shared/requestError": requestErrors,
      "#blokkli/editor/adapter": { defineBlokkliEditAdapter: (factory: unknown) => factory },
      "#blokkli/editor/events": { emitMessage() {} },
      "@directus/sdk": { ...sdk, customEndpoint: (command: Command) => ({ ...command, operation: "custom" }) },
      "~/composables/useAuth": {
        useAuth: () => ({
          isAuthenticated: authState,
          user: currentUser,
          initialize: async () => {},
          getAuthenticatedClient: () => client,
        }),
      },
      "~/stores/auth": { useAuthStore: () => ({ _accessToken: { value: "test-session" } }) },
      "~/shared/blokkliPersistence": persistence,
    },
    {
      crypto: { randomUUID },
      URLSearchParams,
      console: { error() {}, warn() {} },
      useNuxtApp: () => ({ $directus: client, $t: (key: string) => key }),
      useRuntimeConfig: () => ({ public: { clientDirectusUrl: "http://directus.test" } }),
      useNuxtData: () => pageData,
      window: {
        setTimeout: (callback: () => void) => {
          timer = callback;
          return 1;
        },
        clearTimeout() {
          timer = undefined;
        },
        localStorage: {
          get length() {
            return storage.size;
          },
          key: (i: number) => [...storage.keys()][i] ?? null,
          getItem: (key: string) => storage.get(key) ?? null,
          setItem: (key: string, value: string) => storage.set(key, value),
          removeItem: (key: string) => storage.delete(key),
        },
      },
    },
  );
  const adapter = adapterModule.default({
    value: { entityType: "pages", entityUuid: "page-id", entityBundle: "page", language: "de" },
  });
  return {
    adapter,
    requests,
    async autosave() {
      assert.ok(timer);
      timer();
      await new Promise<void>((resolve) => setImmediate(resolve));
    },
    storage,
    pageData,
    setSession(id?: string, nextPermissions?: PermissionMap) {
      authState.value = Boolean(id);
      currentUser.value = id ? { id, first_name: "Test", last_name: "Editor" } : null;
      if (nextPermissions) permissions = nextPermissions;
    },
    liveBlocks: () => plain(liveBlocks),
    draft: () => plain(draft ?? null),
    failPublish: (status?: number) => {
      publishError = status ? { status } : undefined;
    },
    setLibraryItems: (items: Record<string, any>[]) => {
      libraryItems = items;
    },
  };
}

test("legacy root and nested content remains visible without changing IDs, options or non-block data", () => {
  const blocks = [
    {
      uuid: "container",
      bundle: "container",
      options: { layout: "columns-2" },
      props: {
        blocks: [{ uuid: "heading", bundle: "heading", props: { text: "<strong>Existing content</strong>" } }],
        values: [{ key: "unrelated", value: 42 }],
      },
    },
    { uuid: "hidden", bundle: "text", isVisible: false },
  ];
  const result = plain(persistence.mapBlokkliBlocks(blocks));
  assert.equal(result[0].isVisible, true);
  assert.equal(result[0].props.blocks[0].isVisible, true);
  assert.equal(result[0].props.blocks[0].uuid, "heading");
  assert.equal(result[0].props.blocks[0].props.text, "<strong>Existing content</strong>");
  assert.deepEqual(result[0].props.values, blocks[0].props!.values);
  assert.deepEqual(result[0].options, blocks[0].options);
  assert.equal(result[1].isVisible, false);
  assert.equal(blocks[0].isVisible, undefined);
});

test("V2 user and bundle permissions follow the authenticated Directus permissions", async () => {
  const editor = createHarness();
  assert.deepEqual(plain(await editor.adapter.getCurrentUser()), { id: "editor-id", name: "Test Editor" });
  assert.deepEqual(plain(await editor.adapter.getUserPermissions()), [
    "use_blokkli",
    "take_ownership",
    "create_library_item",
  ]);
  const bundles = await editor.adapter.getAllBundles();
  assert.deepEqual(
    plain(bundles.map((bundle: { id: string }) => bundle.id).sort()),
    [...Object.keys(editorBlocks.BLOCK_DEFINITIONS), "from_library"].sort(),
  );
  assert.ok(bundles.some((bundle: { id: string }) => bundle.id === "donation_page"));
  assert.ok(bundles.every((bundle: any) => bundle.permissions.join() === "add,edit,delete"));
  assert.equal(editor.requests.filter((request) => request.path === "/permissions/me").length, 1);
  const reader = createHarness({ permissions: { blocks: { read: { access: "full" } } } });
  assert.deepEqual(plain(await reader.adapter.getUserPermissions()), []);
  assert.ok((await reader.adapter.getAllBundles()).every((bundle: any) => !bundle.permissions.length));
  const anonymous = createHarness({ authenticated: false });
  await assert.rejects(() => anonymous.adapter.getCurrentUser(), /authenticated/);
  assert.deepEqual(plain(await anonymous.adapter.getUserPermissions()), []);
  assert.equal(anonymous.requests.length, 0);
});

test("nested additions, duplication, option and text edits retain V2 state and isolated snapshots", async () => {
  const h = createHarness({ blocks: [{ uuid: "container", bundle: "container", props: { blocks: [] } }] });
  const state = await h.adapter.loadState();
  await h.adapter.addNewBlock({
    bundle: "heading",
    blockUuid: "new-heading",
    host: { type: "block", uuid: "container", fieldName: "blocks" },
    afterUuid: null,
  });
  const before = h.adapter.mapState(state);
  await h.adapter.updateFieldValue({
    uuid: "new-heading",
    fieldName: "text",
    fieldValue: "<div>First</div><div>Second</div>",
  });
  await h.adapter.updateOptions([{ uuid: "new-heading", key: "color", value: "blue" }]);
  const mapped = h.adapter.mapState(state);
  const nested = mapped.mutatedState.fields.find((field: any) => field.entityUuid === "container").list;
  assert.equal(nested[0].uuid, "new-heading");
  assert.equal(nested[0].isVisible, true);
  assert.deepEqual(plain(nested[0].editContext), { isPublished: false, isNew: true });
  assert.deepEqual(plain(mapped.mutatedState.fields[0].list[0].editContext), { isPublished: true, isNew: false });
  assert.equal(state.blocks[0].editContext, undefined);
  assert.equal(nested[0].props.text, "First<br>Second");
  assert.equal(mapped.mutatedState.mutatedOptions["new-heading"].color, "blue");
  assert.notEqual(before.mutatedState.fields[1].list[0].props.text, nested[0].props.text);
  assert.equal(mapped.publishOptions.canSchedule, false);
  await h.adapter.duplicateBlocks(["container"]);
  assert.equal(state.blocks.length, 2);
  assert.notEqual(state.blocks[1].props.blocks[0].uuid, "new-heading");
  assert.equal(state.blocks[1].props.blocks[0].isVisible, true);
  assert.ok(h.storage.size);
});

test("failed and conflicting publication retain drafts and revision; success updates public data", async () => {
  const h = createHarness({ blocks: [{ uuid: "heading", bundle: "heading", props: { text: "Live" } }] });
  const state = await h.adapter.loadState();
  await h.adapter.updateFieldValue({ uuid: "heading", fieldName: "text", fieldValue: "Draft" });
  for (const status of [500, 409]) {
    h.failPublish(status);
    const result = await h.adapter.publish({ closeAfterPublish: true });
    assert.equal(result.success, false);
    assert.equal(h.liveBlocks()[0].props!.text, "Live");
    assert.equal(h.draft()?.draft_blocks[0].props.text, "Draft");
    assert.equal(state.blocks[0].props.text, "Draft");
    assert.equal(h.storage.size, 1);
  }
  h.failPublish();
  assert.equal((await h.adapter.publish({ closeAfterPublish: false })).success, true);
  assert.equal(h.pageData.data.value[0].props!.text, "Draft");
  assert.equal(h.storage.size, 0);
  assert.equal(h.draft(), null);
  const publications = h.requests.filter((request) => request.path === "/blokkli-persistence/publish");
  assert.ok(publications.every((request) => JSON.parse(request.body!).baseRevision === "initial-revision"));
});

test("V2 drag events and multi-selection preserve order across different nested fields", async () => {
  const h = createHarness({
    blocks: [
      { uuid: "first", bundle: "heading" },
      { uuid: "second", bundle: "heading" },
      { uuid: "container", bundle: "container", props: { blocks: [] } },
      { uuid: "timeline", bundle: "timeline", props: { items: [] } },
    ],
  });
  const state = await h.adapter.loadState();
  assert.equal(
    (
      await h.adapter.moveBlock({
        item: { itemType: "existing", block: { uuid: "first", bundle: "heading" } },
        host: { type: "block", uuid: "container", fieldName: "blocks" },
        afterUuid: null,
      })
    ).success,
    true,
  );
  assert.equal(state.blocks[1].props.blocks[0].uuid, "first");
  assert.equal(
    (
      await h.adapter.moveMultipleBlocks({
        uuids: ["second", "first"],
        host: { type: "block", uuid: "timeline", fieldName: "items" },
        afterUuid: null,
      })
    ).success,
    true,
  );
  assert.deepEqual(
    plain(state.blocks.find((block: Block) => block.uuid === "timeline").props.items.map((block: Block) => block.uuid)),
    ["second", "first"],
  );
  assert.equal(state.blocks.find((block: Block) => block.uuid === "container").props.blocks.length, 0);
});

test("a recovered server draft retains the revision it was based on", async () => {
  const h = createHarness({
    blocks: [],
    draft: {
      id: 1,
      owner: "editor-id",
      owner_name: "Test Editor",
      draft_blocks: [{ uuid: "recovered", bundle: "text", props: { content: "Recovered" } }],
      current_index: 0,
      mutations: [{ pluginId: "edit" }],
      base_revision: "older-revision",
      date_updated: new Date().toISOString(),
    },
  });
  const state = await h.adapter.loadState();
  assert.equal(state.blocks[0].isVisible, true);
  await h.adapter.publish();
  const request = h.requests.find((command) => command.path === "/blokkli-persistence/publish")!;
  assert.equal(JSON.parse(request.body!).baseRevision, "older-revision");
});

test("V2 media and reusable libraries expose searchable paginated filters and reference fields", async () => {
  const h = createHarness();
  const media = await h.adapter.mediaLibraryGetResults({ page: 1, filters: { search: " climate " } });
  assert.equal(media.items.length, 24);
  assert.equal(media.total, 49);
  assert.equal(media.filters[0].name, "search");
  assert.equal(media.filters[0].required, false);
  const request = h.requests.find((command) => command.operation === "readFiles")!;
  assert.equal(request.query.offset, 24);
  assert.equal(request.query.filter._or[0].title._icontains, "climate");
  assert.ok(
    (await h.adapter.getDroppableFieldConfig()).every(
      (field: any) => field.type === "reference" && field.allowed[0].type === "media",
    ),
  );
  h.setLibraryItems(
    Array.from({ length: 21 }, (_, index) => ({
      uuid: `library-${index}`,
      bundle: "heading",
      props: { text: `Heading ${index}` },
    })),
  );
  const library = await h.adapter.getLibraryItems({ page: 1, bundles: ["heading"], filters: { search: " Heading " } });
  assert.equal(library.items.length, 20);
  assert.equal(library.total, 41);
  assert.equal(library.filters[0].name, "search");
  assert.equal(library.items[0].item.isVisible, true);
  const libraryRequest = h.requests.find((command) => command.collection === "library_items")!;
  assert.equal(libraryRequest.query.offset, 20);
  assert.equal(libraryRequest.query.filter.label._contains, "Heading");
  h.setLibraryItems([
    {
      uuid: "reusable-container",
      bundle: "container",
      props: {
        blocks: [{ uuid: "legacy-child", bundle: "heading", props: { text: "Nested preview" } }],
      },
    },
  ]);
  const nestedLibrary = await h.adapter.getLibraryItems({ page: 0, bundles: [], filters: {} });
  assert.equal(nestedLibrary.items[0].item.props.blocks[0].isVisible, true);
});

test("cyclic/invalid moves and duplicate IDs cannot discard a subtree or partially move multiple blocks", async () => {
  const h = createHarness({
    blocks: [
      {
        uuid: "outer",
        bundle: "container",
        props: {
          blocks: [
            {
              uuid: "inner",
              bundle: "container",
              props: { blocks: [{ uuid: "heading", bundle: "heading", props: { text: "Keep" } }] },
            },
          ],
        },
      },
      { uuid: "other", bundle: "text", props: { content: "Other" } },
    ],
  });
  const state = await h.adapter.loadState();
  const before = plain(state.blocks);
  for (const host of [
    { uuid: "inner", fieldName: "blocks" },
    { uuid: "outer", fieldName: "blocks" },
    { uuid: "inner", fieldName: "not-a-field" },
    { uuid: "other", fieldName: "blocks" },
  ]) {
    const result = await h.adapter.moveBlock({
      item: { block: { uuid: "outer", bundle: "container" } },
      host: { type: "block", ...host },
      afterUuid: null,
    });
    assert.equal(result.success, false);
    assert.deepEqual(plain(state.blocks), before);
  }
  const multiple = await h.adapter.moveMultipleBlocks({
    uuids: ["other", "missing"],
    host: { type: "block", uuid: "inner", fieldName: "blocks" },
    afterUuid: null,
  });
  assert.equal(multiple.success, false);
  assert.deepEqual(plain(state.blocks), before);
  assert.equal(
    (
      await h.adapter.addNewBlock({
        bundle: "text",
        blockUuid: "other",
        host: { type: "entity", uuid: "page-id" },
        afterUuid: null,
      })
    ).success,
    false,
  );
  assert.deepEqual(plain(state.blocks), before);
});

test("malformed stored drafts and history are rejected before recovery or persistence", async () => {
  for (const data of [
    { draft_blocks: [{ uuid: "bad", bundle: "heading", props: { text: [] } }], mutations: [] },
    { draft_blocks: [], mutations: ["bad"] },
    { draft_blocks: [], mutations: [], current_index: 10 },
  ]) {
    const h = createHarness({ draft: { id: 1, owner: "editor-id", current_index: -1, ...data } });
    await assert.rejects(h.adapter.loadState(), /Invalid recoverable editor draft/);
    assert.equal(
      h.requests.filter((command) => command.operation === "updateItem" || command.operation === "deleteItem").length,
      0,
    );
  }
  const local = createHarness();
  const key = "slk:blokkli-draft:pages:page-id";
  const saved = JSON.stringify({
    ownerId: "editor-id",
    blocks: [{ uuid: "bad", bundle: "heading", props: { text: {} } }],
  });
  local.storage.set(key, saved);
  await assert.rejects(local.adapter.loadState(), /Invalid recoverable editor draft/);
  assert.equal(local.storage.get(key), saved);
});

test("field and option events validate values before modifying live editor state", async () => {
  const h = createHarness({ blocks: [{ uuid: "heading", bundle: "heading", props: { text: "Keep" } }] });
  const state = await h.adapter.loadState();
  const before = plain(state.blocks);
  assert.throws(() => h.adapter.updateFieldValue({ uuid: "heading", fieldName: "text", fieldValue: { bad: true } }));
  assert.throws(() =>
    h.adapter.updateOptions([
      { uuid: "heading", key: "color", value: "blue" },
      { uuid: "heading", key: "__proto__", value: { polluted: true } },
    ]),
  );
  assert.deepEqual(plain(state.blocks), before);
});

test("editor permission caches are isolated between authenticated identities and logout", async () => {
  const h = createHarness();
  assert.ok((await h.adapter.getUserPermissions()).includes("use_blokkli"));
  h.setSession("another-editor", { blocks: { read: { access: "full" } } });
  assert.deepEqual(plain(await h.adapter.getUserPermissions()), []);
  assert.equal(h.requests.filter((command) => command.path === "/permissions/me").length, 2);
  h.setSession();
  assert.deepEqual(plain(await h.adapter.getUserPermissions()), []);
  assert.equal(h.requests.filter((command) => command.path === "/permissions/me").length, 2);
});

test("every registered bundle has checked defaults and unsupported additions leave state intact", async () => {
  const h = createHarness();
  const state = await h.adapter.loadState();
  for (const bundle of Object.keys(editorBlocks.BLOCK_DEFINITIONS)) {
    const result = await h.adapter.addNewBlock({
      bundle,
      blockUuid: `default-${bundle}`,
      host: { type: "entity", uuid: "page-id" },
      afterUuid: null,
    });
    assert.equal(result.success, true, bundle);
  }
  assert.doesNotThrow(() => editorBlocks.parseEditorBlocks(plain(state.blocks)));
  const before = plain(state.blocks);
  const result = await h.adapter.addNewBlock({
    bundle: "unsupported",
    blockUuid: "bad",
    host: { type: "entity", uuid: "page-id" },
    afterUuid: null,
  });
  assert.equal(result.success, false);
  assert.deepEqual(plain(state.blocks), before);
});

test("opening and previewing never create a lock, and old empty locks do not block editing", async () => {
  for (const draft of [undefined, { id: 5, owner: "another-editor", draft_blocks: null, mutations: [] }]) {
    const h = createHarness({ draft });
    const state = await h.adapter.loadState();
    assert.equal(h.adapter.mapState(state).currentUserIsOwner, true);
    assert.deepEqual(h.draft(), draft ?? null);
  }
});

test("explicit takeover restores the latest server draft, history and original revision", async () => {
  const draft = {
    id: 5,
    owner: "another-editor",
    owner_name: "Test Editor",
    current_index: 0,
    mutations: [{ enabled: true }],
    draft_blocks: [{ uuid: "heading", bundle: "heading", props: { text: "Unpublished" } }],
    base_revision: "older-revision",
  };
  const h = createHarness({ draft, blocks: [{ uuid: "heading", bundle: "heading", props: { text: "Live" } }] });
  const state = await h.adapter.loadState();
  assert.equal(h.adapter.mapState(state).currentUserIsOwner, false);
  assert.equal(state.blocks[0].props.text, "Live");
  assert.equal((await h.adapter.publish()).success, false);
  assert.equal((await h.adapter.revertAllChanges()).success, false);
  draft.draft_blocks[0]!.props.text = "Latest";
  assert.equal((await h.adapter.takeOwnership()).success, true);
  assert.equal(h.adapter.mapState(state).currentUserIsOwner, true);
  assert.equal(h.adapter.mapState(state).mutations.length, 1);
  assert.equal(state.blocks[0].props.text, "Latest");
  const claimed = h.draft()?.draft_revision;
  assert.ok(claimed);
  await h.adapter.publish();
  const request = h.requests.find((command) => command.path === "/blokkli-persistence/publish")!;
  assert.equal(JSON.parse(request.body!).baseRevision, "older-revision");
  assert.equal(JSON.parse(request.body!).draftRevision, claimed);
});

test("a newer local timestamp cannot revive a previous ownership revision", async () => {
  const draft = {
    id: 7,
    owner: "editor-id",
    draft_revision: randomUUID(),
    date_updated: "2026-01-01T00:00:00Z",
    draft_blocks: [{ uuid: "heading", bundle: "heading", props: { text: "Transferred" } }],
    mutations: [],
    current_index: -1,
  };
  const h = createHarness({ draft });
  h.storage.set(
    "slk:blokkli-draft:pages:page-id",
    JSON.stringify({
      ownerId: "editor-id",
      draftRevision: randomUUID(),
      updatedAt: "2026-01-02T00:00:00Z",
      blocks: [{ uuid: "heading", bundle: "heading", props: { text: "Stale" } }],
    }),
  );
  const state = await h.adapter.loadState();
  assert.equal(state.blocks[0].props.text, "Transferred");
  await h.adapter.updateFieldValue({ uuid: "heading", fieldName: "text", fieldValue: "Edited" });
  h.failPublish(409);
  await h.adapter.publish();
  const saved = h.draft()?.draft_revision;
  assert.ok(saved && saved !== draft.draft_revision);
  assert.equal(h.storage.size, 2);
  assert.equal(JSON.parse([...h.storage.values()].at(-1)!).draftRevision, saved);
  await h.adapter.revertAllChanges();
  const writes = h.requests.filter((r) => r.path === "/blokkli-persistence/draft").map((r) => JSON.parse(r.body!));
  assert.deepEqual(
    writes.map(({ action, draftRevision }) => [action, draftRevision]),
    [
      ["save", draft.draft_revision],
      ["discard", saved],
    ],
  );
});

test("a lost acknowledgement recovers later edits on reload and on retry, but never after takeover", async () => {
  const options = { blocks: [{ uuid: "heading", bundle: "heading", props: { text: "Live" } }], loseSaveResponse: true };
  const h = createHarness(options);
  await h.adapter.loadState();
  const edit = (fieldValue: string) => h.adapter.updateFieldValue({ uuid: "heading", fieldName: "text", fieldValue });
  await edit("A");
  await h.autosave();
  const saved = h.draft()!;
  assert.ok(saved.draft_save_id);
  await edit("B");
  const reload = createHarness({ draft: saved, storage: h.storage });
  assert.equal((await reload.adapter.loadState()).blocks[0].props.text, "B");
  const reclaimed = createHarness({
    draft: { ...saved, draft_revision: randomUUID(), draft_save_id: null },
    storage: h.storage,
  });
  assert.equal((await reclaimed.adapter.loadState()).blocks[0].props.text, "A");
  options.loseSaveResponse = false;
  await h.autosave();
  assert.equal(h.draft()?.draft_blocks[0].props.text, "B");
  assert.notEqual(h.draft()?.draft_revision, saved.draft_revision);
});

test("a rejected stale tab cannot replace another tab's pending edits or remove them on cleanup", async () => {
  const storage = new Map<string, string>();
  const draft = {
    id: 1,
    owner: "editor-id",
    draft_revision: randomUUID(),
    draft_blocks: [{ uuid: "heading", bundle: "heading", props: { text: "Server" } }],
  };
  const stale = createHarness({ draft: { ...draft, draft_revision: randomUUID() }, storage, rejectSave: true });
  await stale.adapter.loadState();
  const current = createHarness({ draft, storage });
  await current.adapter.loadState();
  const edit = (h: ReturnType<typeof createHarness>, fieldValue: string) =>
    h.adapter.updateFieldValue({ uuid: "heading", fieldName: "text", fieldValue });
  await edit(current, "Pending");
  await edit(stale, "Stale");
  await stale.autosave();
  assert.equal(storage.size, 2);
  const reload = createHarness({ draft, storage });
  assert.equal((await reload.adapter.loadState()).blocks[0].props.text, "Pending");
  await edit(current, "Changed since reload");
  await reload.adapter.revertAllChanges();
  assert.equal(storage.size, 2);
  await current.adapter.revertAllChanges();
  assert.equal(storage.size, 1);
  assert.equal(JSON.parse([...storage.values()][0]!).blocks[0].props.text, "Stale");
});

test("discard reconciles an unacknowledged first save and preview observes revisions without timestamps", async () => {
  const h = createHarness({
    blocks: [{ uuid: "heading", bundle: "heading", props: { text: "Live" } }],
    loseSaveResponse: true,
  });
  await h.adapter.loadState();
  await h.adapter.updateFieldValue({ uuid: "heading", fieldName: "text", fieldValue: "Edit" });
  await h.autosave();
  const saved = h.draft()!;
  const record = { ...saved, date_updated: null, draft_revision: saved.draft_revision };
  const preview = createHarness({ draft: record });
  await preview.adapter.loadState();
  const baseline = await preview.adapter.getLastChanged();
  record.draft_revision = randomUUID();
  const changed = await preview.adapter.getLastChanged();
  assert.notEqual(changed, baseline);
  assert.equal(await preview.adapter.getLastChanged(), changed);
  assert.equal((await h.adapter.revertAllChanges()).success, true);
  assert.equal(h.draft(), null);
  const discard = JSON.parse(h.requests.at(-1)!.body!);
  assert.equal(discard.draftRevision, saved.draft_revision);
});

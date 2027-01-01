/** Explicit, offline regressions against the actual rebuilt vendor bytes and resolved dependencies. */
import { dependencyReplacements } from "./dependency-replacements.ts";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { createServer, Agent as HttpAgent } from "node:http";
import { isIP } from "node:net";
import { Readable } from "node:stream";

const require = createRequire("/directus/package.json");
const root = dirname(require.resolve("@directus/api/package.json"));
const api = createRequire(join(root, "package.json"));
// The pinned Studio defaults to the first built-in layer, ahead of settings.basemaps.
const studio = readFileSync(
  join(dirname(api.resolve("@directus/app/package.json")), "dist/assets/v-form-DeyhrAq5.js"),
  "utf8",
);
assert.ok(!studio.includes(".tile.openstreetmap.org"));
assert.ok(!studio.includes("removeControl(N.attribution)"));
assert.equal(studio.split("new fY.AttributionControl({compact:!1})").length, 3);
assert.ok(studio.includes("https://tile.openstreetmap.org/{z}/{x}/{y}.png"));
assert.ok(studio.includes('href="https://www.openstreetmap.org/copyright"'));
assert.ok(studio.includes('e.url.startsWith("https://tile.openstreetmap.org/")'));
assert.ok(studio.includes('referrerPolicy:"strict-origin",credentials:"omit"'));
const studioHtml = readFileSync(join(dirname(api.resolve("@directus/app/package.json")), "dist/index.html"), "utf8");
assert.match(studioHtml, /index\.It9epdPJ\.entry\.js\?slk=([a-f0-9]{16})[\s\S]*v-form-DeyhrAq5\.js\?slk=\1/);
const silent = { warn() {}, error() {}, info() {} };
function load(file: string, dependencies: Record<string, unknown> = {}): Record<string, any> {
  const source = readFileSync(join(root, file), "utf8");
  const names = /export \{ ([^}]+) \};/.exec(source)?.[1];
  assert.ok(names, `Expected reviewed exports in ${file}`);
  const code = source
    .replace(/^import .*;\r?\n/gm, "")
    .replace(/export \{ [^}]+ \};/, "")
    .replaceAll("import.meta.url", JSON.stringify(pathToFileURL(join(root, file)).href));
  const exports = names.replace(/(\w+) as (\w+)/g, "$2: $1");
  return runInNewContext(`(function(){${code}; return {${exports}};})()`, {
    URL,
    Uint8Array,
    Buffer,
    console,
    setTimeout,
    clearTimeout,
    useEnv: () => ({}),
    useLogger: () => silent,
    ...dependencies,
  }) as Record<string, any>;
}
let passed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  await run();
  passed++;
  console.info(`PASS ${name}`);
}

await check("raster uploads preserve resolution through 5 MB and only store a reduced image above it", async () => {
  const sharp = api("sharp");
  const writes: Buffer[] = [];
  const names: string[] = [];
  const disk = {
    async write(name: string, stream: Readable) {
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      names.push(name);
      writes.push(Buffer.concat(chunks));
    },
    stat: async () => ({ size: writes.at(-1)?.length }),
  };
  const { FilesService } = load("dist/services/files.js", {
    useEnv: () => ({ ASSETS_TRANSFORM_IMAGE_MAX_DIMENSION: 6000 }),
    slkSharp: sharp,
    SLKReadable: Readable,
    path,
    toArray: () => ["local"],
    clone: structuredClone,
    getStorage: async () => ({ location: () => disk }),
    ItemsService: class {
      createOne() {
        return "fixture";
      }
      updateOne() {}
    },
    extractMetadata: (_location: string, payload: Record<string, unknown>) => {
      for (const key of ["width", "height", "metadata"]) assert.ok(!(key in payload));
      return {};
    },
    InvalidPayloadError: Error,
    ContentTooLargeError: Error,
  });
  const files = new FilesService({});
  async function upload(bytes: Buffer, format: string, length = bytes.length, expectedWrites = 1) {
    const before = writes.length;
    await files.uploadOne(
      Readable.from([bytes, Buffer.alloc(length - bytes.length)]),
      { type: "image/" + format, filename_download: "test." + format, folder: null, width: 1, height: 2, metadata: {} },
      undefined,
      { emitEvents: false },
    );
    assert.equal(writes.length, before + expectedWrites);
    const output = writes[before]!;
    if (length > 5_000_000) assert.ok(output.length <= 5_000_000);
    const data = await sharp(output, { animated: true }).metadata();
    assert.equal(data.format, format);
    assert.equal(data.exif, undefined);
    return data;
  }
  const jpeg = await sharp({ create: { width: 3200, height: 800, channels: 3, background: "blue" } })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  const atLimit = await upload(jpeg, "jpeg", 5_000_000);
  assert.deepEqual([atLimit.width, atLimit.height], [800, 3200]);
  const over = await upload(jpeg, "jpeg", 5_000_001);
  assert.deepEqual([over.width, over.height], [640, 2560]);
  const dense = await sharp(randomBytes(1280 * 1024 * 4), { raw: { width: 1280, height: 1024, channels: 4 } })
    .png()
    .toBuffer();
  assert.ok(dense.length > 5_000_000);
  const png = await upload(dense, "png");
  assert.ok(png.hasAlpha && png.width < 1280 && png.height < 1024);
  const frames = await sharp(Buffer.concat([Buffer.alloc(3000 * 300 * 3), Buffer.alloc(3000 * 300 * 3, 255)]), {
    raw: { width: 3000, height: 600, channels: 3, pageHeight: 300 },
  })
    .webp({ loop: 2, delay: [30, 120] })
    .toBuffer();
  const animated = await upload(frames, "webp", 5_000_001);
  assert.deepEqual(
    [animated.pages, animated.width, animated.pageHeight, animated.loop, animated.delay],
    [2, 2560, 256, 2, [30, 120]],
  );
  await assert.rejects(upload(jpeg, "png"));
  await assert.rejects(upload(Buffer.from("invalid"), "jpeg"));
  await assert.rejects(upload(jpeg, "jpeg", 20 * 1024 * 1024 + 1));
  assert.equal(writes.length, 4);
  const panorama = await sharp({ create: { width: 6400, height: 800, channels: 3, background: "blue" } })
    .jpeg()
    .toBuffer();
  const preserved = await upload(panorama, "jpeg", panorama.length, 2);
  assert.deepEqual([preserved.width, preserved.height], [6400, 800]);
  assert.deepEqual(names.slice(-2), ["fixture.jpeg", "fixture__slk_web"]);
  const display = await sharp(writes.at(-1)).metadata();
  assert.deepEqual([display.width, display.height], [2560, 320]);
});

await check("legacy PNGs use the requested resize and derivative cache key after access checks", async () => {
  const sharp = api("sharp");
  const png = await sharp({ create: { width: 800, height: 284, channels: 3, background: "white" } })
    .png()
    .toBuffer();
  const messages: unknown[] = [];
  let reads = 0;
  let bytes = png;
  let allowed = true;
  const file = { type: "image/png", storage: "local", filesize: String(png.length), filename_disk: "PRIVATE.png" };
  let current: typeof file & { width?: number; height?: number } = file;
  const cache = new Map<string, Buffer>();
  let webSource: Buffer | undefined;
  const location = {
    exists: async (name: string) => name === file.filename_disk || cache.has(name),
    read: async (name: string, input: { range?: { end: number } }) => {
      if (name === "id__slk_web" && webSource) return Readable.from([webSource]);
      if (name !== file.filename_disk) return Readable.from([cache.get(name)]);
      if (input.range) {
        assert.equal(input.range.end, bytes.length - 1);
        reads++;
      }
      return Readable.from([bytes.subarray(0, 10), bytes.subarray(10)]);
    },
    write: async (name: string, stream: Readable) => {
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      cache.set(name, Buffer.concat(chunks));
    },
    stat: async (name: string) => ({ size: name === "id__slk_web" ? webSource?.length : undefined }),
  };
  const { AssetsService } = load("dist/services/assets.js", {
    ...load("dist/utils/transformations.js"),
    SLKReadable: Readable,
    path,
    sharp,
    hash: api("object-hash"),
    contentType: api("mime-types").contentType,
    getSharpInstance: () => sharp(),
    getMilliseconds: () => 10000,
    clamp: (v: number) => v,
    FilesService: class {
      async readOne() {
        return { ...current };
      }
    },
    getStorage: async () => ({ location: () => location }),
    isValidUuid: () => true,
    validateItemAccess: async () => ({ allowedRootFields: ["*"], accessAllowed: allowed }),
    ForbiddenError: Error,
    IllegalAssetTransformationError: Error,
    SUPPORTED_IMAGE_TRANSFORM_FORMATS: ["image/png", "image/jpeg"],
    useLogger: () => ({ warn: (details: unknown) => messages.push(details) }),
    useEnv: () => ({ ASSETS_TRANSFORM_MAX_CONCURRENT: 8, ASSETS_TRANSFORM_IMAGE_MAX_DIMENSION: 6000 }),
  });
  const service = new AssetsService({
    knex: { select: () => ({ from: () => ({ first: async () => ({}) }) }) },
    accountability: {},
  });
  const inspect = async (params?: Record<string, number>, range?: { start: number }) => {
    const { stream } = await service.getAsset("id", params && { transformationParams: params }, range);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const { width, height } = await sharp(Buffer.concat(chunks)).metadata();
    return [width, height];
  };
  allowed = false;
  await assert.rejects(inspect({ width: 240 }));
  allowed = true;
  assert.deepEqual(await inspect(), [800, 284]);
  assert.equal(reads, 0);
  assert.deepEqual(await inspect({ quality: 80 }), [800, 284]);
  assert.deepEqual(await inspect({ quality: 80 }), [800, 284]);
  assert.equal(reads, 1);
  assert.deepEqual(await inspect({ width: 240, quality: 80 }), [240, 85]);
  assert.deepEqual(await inspect({ width: 240 }), [240, 85]);
  assert.deepEqual(await inspect({ height: 142 }), [400, 142]);
  assert.equal(cache.size, 4);
  await assert.rejects(inspect({ width: 4097 }));
  const before = reads;
  for (const patch of [
    { width: 6720, height: 4480 },
    { storage: "remote" },
    { filesize: "1048577" },
    { type: "image/jpeg" },
  ]) {
    current = { ...file, ...patch };
    await assert.rejects(inspect({ width: 241, quality: 70 }));
  }
  current = file;
  await assert.rejects(inspect({ width: 240 }, { start: 2 }));
  assert.equal(reads, before);
  bytes = Buffer.alloc(png.length);
  await assert.rejects(inspect({ width: 240 }));
  assert.equal(reads, before + 1);
  bytes = await sharp({ create: { width: 6001, height: 1, channels: 3, background: "white" } })
    .png()
    .toBuffer();
  current = { ...file, filesize: String(bytes.length) };
  await assert.rejects(inspect({ width: 240 }));
  assert.match(JSON.stringify(messages.at(-1)), /oversized_source/);
  assert.match(JSON.stringify(messages.at(-2)), /missing_dimensions/);
  assert.doesNotMatch(JSON.stringify(messages), /PRIVATE/);
  current = { ...file, width: 6400, height: 800 };
  await assert.rejects(inspect({ width: 480 }));
  webSource = bytes;
  await assert.rejects(inspect({ width: 480 }));
  webSource = await sharp({ create: { width: 2560, height: 320, channels: 3, background: "green" } })
    .png()
    .toBuffer();
  allowed = false;
  await assert.rejects(inspect({ width: 480 }));
  allowed = true;
  assert.deepEqual(await inspect({ width: 480 }), [480, 60]);
  webSource = undefined;
  assert.deepEqual(await inspect({ width: 480 }), [480, 60]);
  await assert.rejects(inspect({ width: 960 }));
});

await check("Directus confines simulated headers and SMTP envelope after filters, including native mail", async () => {
  const sink = "qa+preview@example.net";
  const production = {
    SLK_ENV: "production",
    SLK_DEPLOYMENT_TARGET: "production",
    PUBLIC_URL: "https://www.stadt-land-klima.de/directus",
    SMTP_SEND_MODE: "live",
  };
  const env = { EMAIL_TRANSPORT: "smtp", EMAIL_FROM: "system@example.net", EMAIL_TEMPLATES_PATH: "." };
  const options = {
    to: ["one@example.org", { name: "Two", address: "two@example.org" }],
    cc: "copy@example.org",
    bcc: "blind@example.org",
    replyTo: "reply@example.org",
    sender: "sender@example.org",
    from: "untrusted@example.org",
    envelope: { from: "return@example.org", to: ["hidden@example.org"] },
    headers: {
      "Resent-To": "resent@example.org",
      Bcc: "other@example.org",
      "Disposition-Notification-To": "read@example.org",
    },
    subject: "Private notification",
    text: "Plain original",
    html: "<p>Body</p>",
    attachments: [{ filename: "example.txt", content: "attached" }],
  };
  function mailer(settings: Record<string, string | undefined>) {
    // The only available transport is an in-memory MIME buffer, even for live mode.
    return load("dist/mailer.js", {
      createRequire,
      useEnv: () => env,
      process: { env: settings },
      getConfigFromEnv: () => ({}),
      nodemailer: { createTransport: () => api("nodemailer").createTransport({ streamTransport: true, buffer: true }) },
    }).default;
  }
  for (const address of [
    undefined,
    "",
    "broken",
    "a@example.org,b@example.org",
    "a@example.org\r\nBcc: b@example.org",
  ]) {
    const getMailer = mailer({ SMTP_SIMULATED_MAIL_ADDRESS: address });
    // A failed initialization must not cache an unguarded transport.
    for (let attempt = 0; attempt < 2; attempt++)
      assert.throws(() => getMailer(), /SMTP_SIMULATED_MAIL_ADDRESS must be one mailbox/);
  }
  function preview(mime: string) {
    const boundary = /boundary="([^"]+)"/.exec(mime)?.[1];
    assert.ok(boundary);
    const parts = mime.split("--" + boundary);
    assert.equal(parts.length, 4, "Only the notice and a single attached message");
    const [headers, notice, attachment] = parts;
    assert.ok(headers!.includes("To: " + sink) && headers!.includes("Reply-To: " + sink));
    assert.doesNotMatch(headers!, /^(Cc|Bcc|Resent-To|Disposition-Notification-To|Sender):/im);
    assert.doesNotMatch(headers!, /@example\.org/);
    assert.match(notice!, /Content-Type: text\/plain/);
    assert.equal(
      notice!.split("\r\n\r\n")[1]?.trim(),
      "Dies ist eine Testmail aus der Staging-Umgebung.\r\nDie Originalnachricht findest du im Anhang.",
    );
    assert.match(attachment!, /Content-Type: message\/rfc822; name=original\.eml/);
    assert.match(attachment!, /Content-Disposition: attachment; filename=original\.eml/);
    return attachment!.slice(attachment!.indexOf("\r\n\r\n") + 4);
  }
  for (const overrides of [
    { SMTP_SEND_MODE: "simulated" },
    { SMTP_SEND_MODE: undefined },
    { SMTP_SEND_MODE: "LIVE" },
    { SLK_DEPLOYMENT_TARGET: "staging" },
    { SLK_DEPLOYMENT_TARGET: "future" },
    { SLK_DEPLOYMENT_TARGET: undefined },
    { SLK_ENV: "development" },
    { PUBLIC_URL: "https://stadt-land-klima.de.example.org" },
    { PUBLIC_URL: "invalid" },
    { PUBLIC_URL: "blob:https://stadt-land-klima.de/uuid" },
    {},
  ]) {
    const live = !Object.keys(overrides).length;
    const getMailer = mailer({ ...production, ...overrides, SMTP_SIMULATED_MAIL_ADDRESS: live ? undefined : sink });
    const { MailService } = load("dist/services/mail/index.js", {
      useEnv: () => env,
      path,
      fileURLToPath,
      Liquid: class {},
      database_default: () => ({}),
      useEmailRateLimiterQueue: async () => {},
      isObject: () => false,
      getMailer,
      emitter_default: { emitFilter: async () => structuredClone(options) },
    });
    const service = new MailService({ schema: {} });
    assert.equal(service.mailer.slkSendMode, live ? "live" : "simulated");
    const result = await service.send({ html: options.html }, { defaultTemplateData: { projectName: "SLK" } });
    const mime = result.message.toString();
    assert.match(mime.split("\r\n\r\n")[0]!, /Subject: Private notification/);
    assert.match(mime, /<p>Body<\/p>/);
    assert.match(mime, /example\.txt/);
    if (live) {
      assert.doesNotMatch(mime, /original\.eml|Staging-Umgebung/);
      assert.deepEqual(result.envelope.to, ["hidden@example.org"]);
      assert.match(mime, /copy@example.org/);
      assert.match(mime, /reply@example.org/);
    } else {
      assert.deepEqual(result.envelope.to, [sink]);
      assert.equal(result.envelope.from, env.EMAIL_FROM);
      const original = preview(mime);
      assert.match(original, /From: SLK <untrusted@example.org>/);
      assert.match(original, /To: one@example.org, Two <two@example.org>/);
      assert.match(original, /Cc: copy@example.org/);
      assert.match(original, /Bcc: blind@example.org/);
      assert.match(original, /Reply-To: reply@example.org/);
      assert.match(original, /Subject: Private notification/);
      assert.match(original, /Plain original/);
      assert.match(original, /<p>Body<\/p>/);
      assert.match(original, /filename=example\.txt/);
      assert.ok(original.includes(Buffer.from("attached").toString("base64")));
      assert.doesNotMatch(mime, /(hidden|other|resent|read|return)@example.org/);
      const raw = await getMailer().sendMail({ ...options, raw: "To: raw@example.org\r\n\r\nraw" });
      assert.deepEqual(raw.envelope.to, [sink]);
      assert.doesNotMatch(raw.message.toString(), /raw@example/);
      const blind = await getMailer().sendMail({ bcc: ["one@example.org", "two@example.org"] });
      assert.deepEqual(blind.envelope.to, [sink]);
      assert.match(preview(blind.message.toString()), /Bcc: one@example.org, two@example.org/);
      for (const path of ["/etc/hostname", "https://example.invalid/attachment"]) {
        await assert.rejects(
          getMailer().sendMail({ ...options, attachments: [{ path }] }),
          /Could not compose simulated email/,
        );
      }
      await assert.rejects(getMailer().sendMail({ to: [{ address: {} }] }), /Invalid mail recipient/);
      // A late compile plugin cannot silently add another delivery address.
      getMailer().use("compile", (mail: { data: { envelope: { to: string[] } } }, next: () => void) => {
        mail.data.envelope.to.push("late@example.org");
        next();
      });
      await assert.rejects(getMailer().sendMail(options), /Unsafe simulated mail envelope/);
    }
  }
});

await check("mail flows await transport acceptance and sanitize rejected or cancelled sends", async () => {
  let accept!: (value: unknown) => void;
  let send: (message: unknown) => Promise<unknown> = () =>
    new Promise((resolve) => {
      accept = resolve;
    });
  let sent: any;
  let limited = 0;
  const logs: unknown[] = [];
  const operation = load("dist/operations/mail/index.js", {
    defineOperationApi: (value: unknown) => value,
    md: (body: string) => body,
    useLogger: () => ({ error: (...args: unknown[]) => logs.push(args) }),
    useFlowsEmailRateLimiter: async (id: string) => {
      assert.equal(id, "flow-id");
      limited++;
    },
    MailService: class {
      async send(message: unknown) {
        sent = message;
        return send(message);
      }
    },
  }).default;
  const context = {
    accountability: { user: "user-id" },
    database: {},
    getSchema: async () => ({}),
    flow: { id: "flow-id" },
  };
  const payload = {
    to: "approved@example.invalid",
    subject: "Welcome",
    type: "template",
    template: "welcome",
    data: { url: "secret-reset-link" },
  };
  let completed = false;
  const pending = operation.handler(payload, context).then(() => {
    completed = true;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(completed, false);
  assert.equal(limited, 1);
  assert.equal(sent.to, payload.to);
  assert.equal(sent.template.name, payload.template);
  assert.equal(sent.template.data.url, payload.data.url);
  accept({ accepted: [payload.to] });
  await pending;
  assert.equal(completed, true);
  for (const outcome of ["reject", "cancel"]) {
    send = async () => {
      if (outcome === "reject") throw new Error("SMTP password secret-reset-link approved@example.invalid");
      return null;
    };
    await assert.rejects(operation.handler(payload, context), /^Error: Mail transport did not accept the message$/);
  }
  assert.equal(limited, 3);
  assert.equal(logs.length, 2);
  assert.ok(!/SMTP|secret-reset-link|approved@example/.test(JSON.stringify(logs)));
});

await check("unauthorized flow/user deletion has no cleanup side effects", async () => {
  for (const [file, name] of [
    ["flows", "FlowsService"],
    ["users", "UsersService"],
  ]) {
    let writes = 0;
    let deny = true;
    const knex = () => ({
      update: () => {
        writes++;
        return { whereIn: async () => {} };
      },
    });
    class ItemsService {
      knex = knex;
      accountability = { user: null, role: null };
      schema = {};
      async deleteMany() {
        return ["id"];
      }
    }
    const validateAccess = async () => {
      if (deny) throw new Error("FORBIDDEN");
    };
    const service = new (load(`dist/services/${file}.js`, {
      ItemsService,
      validateAccess,
      validateRemainingAdminUsers: async () => {},
      getFlowManager: () => ({ reload: async () => {} }),
    })[name])({ knex, accountability: { user: null, role: null } });
    service.clearUserSessions = async () => {};
    await assert.rejects(service.deleteMany(["id"]), /FORBIDDEN/);
    assert.equal(writes, 0);
    deny = false;
    await service.deleteMany(["id"]);
    assert.equal(writes, file === "users" ? 3 : 1);
  }
});

await check("shares flush permissions only after an authorized mutation", async () => {
  let cleared = 0;
  let deny = true;
  class ItemsService {
    async updateMany() {
      if (deny) throw Error("FORBIDDEN");
      return ["id"];
    }
    async deleteMany() {
      if (deny) throw Error("FORBIDDEN");
      return ["id"];
    }
  }
  const { SharesService } = load("dist/services/shares.js", {
    ItemsService,
    clearCache: async () => {
      cleared++;
    },
  });
  for (const method of ["updateMany", "deleteMany"]) {
    deny = true;
    await assert.rejects(new SharesService()[method](["id"], {}), /FORBIDDEN/);
    assert.equal(cleared, method === "updateMany" ? 0 : 1);
    deny = false;
    await new SharesService()[method](["id"], {});
  }
  assert.equal(cleared, 2);
});

await check(
  "share updates reject creator reassignment and validate every effective shared target before mutation",
  async () => {
    let writes = 0;
    let cleared = 0;
    let allow = false;
    const checked: unknown[] = [];
    const originals = [
      { collection: "articles", item: "one" },
      { collection: "pages", item: "two" },
    ];
    class ItemsService {
      accountability = { user: "editor", admin: false };
      knex = { select: () => ({ from: () => ({ whereIn: async () => originals }) }) };
      async updateMany() {
        writes++;
        return ["share-one", "share-two"];
      }
    }
    const { SharesService } = load("dist/services/shares.js", {
      ItemsService,
      InvalidPayloadError: class extends Error {},
      validateAccess: async (access: unknown) => {
        checked.push(access);
        if (!allow) throw Error("FORBIDDEN");
      },
      clearCache: async () => {
        cleared++;
      },
    });
    const service = new SharesService();
    for (const data of [{ user_created: "admin", role: "admin" }, { user_created: null }])
      await assert.rejects(service.updateMany(["share-one"], data));
    assert.equal(checked.length, 0);
    for (const data of [{ collection: "private", item: "secret" }, { item: "secret" }, { collection: "private" }])
      await assert.rejects(service.updateMany(["share-one", "share-two"], data), /FORBIDDEN/);
    assert.equal(writes, 0);
    assert.equal(cleared, 0);
    allow = true;
    checked.length = 0;
    await service.updateMany(["share-one", "share-two"], { item: "allowed" });
    assert.deepEqual(
      JSON.parse(JSON.stringify(checked)),
      originals.map((row) => ({
        accountability: service.accountability,
        action: "share",
        collection: row.collection,
        primaryKeys: ["allowed"],
      })),
    );
    assert.equal(writes, 1);
    assert.equal(cleared, 1);
    checked.length = 0;
    await service.updateMany(["share-one"], { name: "Renamed", role: "reader" });
    assert.equal(checked.length, 0);
    assert.equal(writes, 2);
  },
);

await check("settings/deployment side effects follow successful mutations", async () => {
  let reports = 0;
  class ItemsService {
    knex = { select: () => ({ from: () => ({ first: async () => ({ project_id: "id" }) }) }) };
    async upsertSingleton() {
      throw Error("FORBIDDEN");
    }
  }
  const { SettingsService } = load("dist/services/settings.js", {
    ItemsService,
    sendReport: async () => {
      reports++;
    },
    version: "11.17.4",
  });
  await assert.rejects(new SettingsService().setOwner({}), /FORBIDDEN/);
  assert.equal(reports, 0);
  let webhooks = 0;
  class DeploymentItems {
    async deleteOne() {
      throw Error("FORBIDDEN");
    }
  }
  const { DeploymentService } = load("dist/services/deployment.js", {
    ItemsService: DeploymentItems,
    getMilliseconds: () => 1000,
  });
  const service = new DeploymentService();
  service.readByProvider = async () => ({ id: "id", webhook_ids: ["hook"] });
  service.getDriver = async () => ({
    unregisterWebhook: async () => {
      webhooks++;
    },
  });
  await assert.rejects(service.deleteByProvider("provider"), /FORBIDDEN/);
  assert.equal(webhooks, 0);
  let deleted = false;
  service.deleteOne = async () => {
    deleted = true;
    return "id";
  };
  service.getDriver = async () => {
    assert.equal(deleted, false, "resolve credentials before deleting their row");
    return {
      unregisterWebhook: async () => {
        assert.equal(deleted, true);
        webhooks++;
      },
    };
  };
  assert.equal(await service.deleteByProvider("provider"), "id");
  assert.equal(webhooks, 1);
});

await check("manual flow rejects anonymous/share callers and preserves authenticated/webhook execution", async () => {
  const flow = { id: "manual", trigger: "manual", options: { collections: ["articles"], requireSelection: false } };
  class FlowsService {
    async readByQuery() {
      return [flow];
    }
  }
  const { getFlowManager } = load("dist/flows.js", {
    FlowsService,
    PQueue: class {
      pending = 0;
    },
    useBus: () => ({ subscribe() {} }),
    database_default: () => ({}),
    getSchema: async () => ({}),
    constructFlowTree: (value: unknown) => value,
    ForbiddenError: Error,
  });
  const manager = getFlowManager();
  await manager.load();
  let executed = 0;
  manager.executeFlow = async () => {
    executed++;
  };
  for (const accountability of [
    undefined,
    { user: null, role: null, admin: false },
    { share: "share", user: null, role: null },
  ])
    await assert.rejects(
      manager.runWebhookFlow("POST-manual", { body: { collection: "articles" } }, { accountability }),
    );
  assert.equal(executed, 0);
  await manager.runWebhookFlow(
    "POST-manual",
    { body: { collection: "articles" } },
    { accountability: { user: "user", admin: true } },
  );
  assert.equal(executed, 1);
  // Webhook registration remains a separate, unchanged branch, exercised by application mail workflows.
});

await check(
  "minimal AND persisted wildcard settings grants conceal sensitive fields while preserving editor model choices",
  () => {
    const { systemFieldRows, appAccessMinimalPermissions } = api("@directus/system-data");
    const { withAppMinimalPermissions } = load("dist/permissions/lib/with-app-minimal-permissions.js", {
      systemFieldRows,
      appAccessMinimalPermissions,
      cloneDeep: structuredClone,
      filterItems: (items: unknown) => items,
    });
    const permission = { collection: "directus_settings", action: "read", fields: ["*"] };
    for (const app of [true, false]) {
      const result = withAppMinimalPermissions({ app, admin: false }, [permission]);
      for (const row of result.filter((row: any) => row.collection === "directus_settings")) {
        assert.ok(!row.fields.includes("*"));
        assert.ok(!row.fields.includes("ai_openai_compatible_headers"));
        assert.ok(!row.fields.includes("ai_system_prompt"));
        assert.ok(!row.fields.includes("mcp_system_prompt"));
        assert.ok(row.fields.includes("project_name"));
        assert.ok(row.fields.includes("ai_openai_compatible_models"));
      }
    }
    assert.deepEqual(withAppMinimalPermissions({ app: false, admin: true }, [permission]), [permission]);
  },
);

await check("mail rendering rejects traversal/symlinks and preserves layouts and bundled templates", async () => {
  const directory = mkdtempSync(join(tmpdir(), "slk-vendor-mail-"));
  try {
    const templates = join(directory, "templates");
    mkdirSync(templates);
    writeFileSync(join(directory, "private.liquid"), "PRIVATE");
    symlinkSync(join(directory, "private.liquid"), join(templates, "escape.liquid"));
    writeFileSync(join(templates, "base.liquid"), "Welcome {% block body %}{% endblock %}");
    writeFileSync(join(templates, "safe.liquid"), '{% layout "base" %}{% block body %}{{name}}{% endblock %}');
    const { MailService } = load("dist/services/mail/index.js", {
      useEnv: () => ({ EMAIL_TEMPLATES_PATH: templates }),
      path,
      fileURLToPath,
      Liquid: api("liquidjs").Liquid,
      fse: api("fs-extra"),
      InvalidPayloadError: Error,
      getMailer: () => ({}),
      database_default: () => ({}),
    });
    const mail = new MailService({ schema: {} });
    assert.match(await mail.renderTemplate("safe", { name: "Grüße" }), /Welcome Grüße/);
    for (const name of ["../../private", "/tmp/private", "..\\private", "escape", "safe/../private", "safe\0"])
      await assert.rejects(mail.renderTemplate(name, {}));
    const { MailService: DefaultMail } = load("dist/services/mail/index.js", {
      useEnv: () => ({ EMAIL_TEMPLATES_PATH: join(directory, "missing-custom-root") }),
      path,
      fileURLToPath,
      Liquid: api("liquidjs").Liquid,
      fse: api("fs-extra"),
      InvalidPayloadError: Error,
      getMailer: () => ({}),
      database_default: () => ({}),
    });
    assert.ok(
      (
        await new DefaultMail({ schema: {} }).renderTemplate("password-reset", {
          projectName: "Test",
          url: "https://example.org/reset",
        })
      ).length > 0,
    );
    const engine = new (api("liquidjs").Liquid)();
    assert.doesNotMatch(await engine.parseAndRender("{%assign r=1|valueOf%}{{r|inspect}}"), /context|renderer|scopes/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

await check("Mistral thinking chunks stay separate from the streamed chat answer", async () => {
  const { createOpenAICompatible } = api("@ai-sdk/openai-compatible");
  const { streamText } = api("ai");
  const model = "mistral-large-latest";
  const chunks = [[{ type: "thinking", thinking: [{ type: "text", text: "Der" }] }], "Hallo", null].map((content) => ({
    object: "chat.completion.chunk",
    model,
    choices: [{ index: 0, delta: { content }, finish_reason: content === null ? "stop" : null }],
  }));
  const stream = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n";
  const mistral = createOpenAICompatible({
    name: "Mistral",
    baseURL: "https://mistral.invalid/v1",
    apiKey: "fixture",
    fetch: async () => new Response(stream, { headers: { "Content-Type": "text/event-stream" } }),
  });
  const result = streamText({ model: mistral(model), prompt: "Hallo", maxRetries: 0 });
  // A rejected thinking chunk can still be followed by a successful text delta and finish.
  for await (const event of result.fullStream) {
    if (event.type === "error") throw event.error;
  }
  assert.equal(await result.reasoningText, "Der");
  assert.equal(await result.text, "Hallo");
  assert.equal(await result.finishReason, "stop");
});

await check("AI downloads use validated HTTP agents, bounded transfers and no environment proxy", async () => {
  let options: any;
  const calls: any[] = [];
  const { createUiStream } = load("dist/ai/chat/lib/create-ui-stream.js", {
    getDevToolsMiddleware: () => null,
    buildProviderConfigs: () => [{ type: "test" }],
    createAIProviderRegistry: () => ({ languageModel: () => ({}) }),
    getProviderOptions: () => ({}),
    getAITelemetryConfig: () => null,
    SYSTEM_PROMPT: "",
    applyAnthropicToolSearch: (_p: unknown, _m: unknown, tools: unknown) => tools,
    convertToModelMessages: async (messages: unknown) => messages,
    transformFilePartsForProvider: (messages: unknown) => messages,
    stepCountIs: () => ({}),
    streamText: (value: unknown) => {
      options = value;
    },
    getAxios: async () => ({
      get: async (url: string, config: unknown) => {
        calls.push({ url, config });
        return { data: Buffer.from("safe"), headers: { "content-type": "text/plain" } };
      },
    }),
  });
  await createUiStream([], { provider: "test", model: "test", tools: {}, aiSettings: {} });
  const downloaded = await options.experimental_download([
    { url: new URL("https://example.org/file"), isUrlSupportedByModel: false },
  ]);
  assert.equal(Buffer.from(downloaded[0].data).toString(), "safe");
  assert.equal(calls[0].config.proxy, false);
  assert.equal(calls[0].config.maxContentLength, 10485760);
  assert.equal(calls[0].config.maxRedirects, 5);
  for (const url of ["file:///etc/passwd", "http://user:password@example.org/"])
    await assert.rejects(options.experimental_download([{ url: new URL(url), isUrlSupportedByModel: false }]));
  assert.equal(calls.length, 1);
  // Exercise the REAL Directus connection-time IP validator, including redirects/DNS.
  process.env.IMPORT_IP_DENY_LIST =
    "0.0.0.0,127.0.0.0/8,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,169.254.169.254,::1/128,fc00::/7,fe80::/10";
  const { getAxios } = await import(pathToFileURL(join(root, "dist/request/index.js")).href);
  let reached = 0;
  const server = createServer((_req, res) => {
    reached++;
    res.end("PRIVATE");
  });
  await new Promise<void>((resolve) => server.listen(0, "0.0.0.0", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    for (const host of ["127.0.0.1", "localhost", "0.0.0.0"])
      await assert.rejects((await getAxios()).get(`http://${host}:${address.port}`, { proxy: false, timeout: 3000 }));
    assert.equal(reached, 0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

await check("HTTP redirects cannot escape connection-time IP validation", async () => {
  const { agentWithIpValidation } = load("dist/request/agent-with-ip-validation.js", {
    isIP,
    isDeniedIp: (address: string) => address === "127.0.0.2",
  });
  let secretReads = 0;
  const server = createServer((request, response) => {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    if (request.url === "/redirect") {
      response.writeHead(302, { Location: `http://127.0.0.2:${address.port}/secret` });
      response.end();
    } else {
      secretReads++;
      response.end("PRIVATE");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "0.0.0.0", resolve));
  const agent = agentWithIpValidation(new HttpAgent());
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const axios = api("axios").default;
    await assert.rejects(
      axios.get(`http://127.0.0.1:${address.port}/redirect`, { httpAgent: agent, proxy: false, timeout: 3000 }),
      /denied IP/,
    );
    assert.equal(secretReads, 0);
    const dnsAgent = agentWithIpValidation(
      new HttpAgent({
        lookup: ((_host: string, options: { all?: boolean }, done: (...args: any[]) => void) => {
          if (options.all) setImmediate(() => done(null, [{ address: "127.0.0.2", family: 4 }]));
          else setImmediate(() => done(null, "127.0.0.2", 4));
        }) as any,
      }),
    );
    try {
      await assert.rejects(
        axios.get(`http://public-looking.invalid:${address.port}/secret`, {
          httpAgent: dnsAgent,
          proxy: false,
          timeout: 3000,
        }),
        /denied IP/,
      );
      assert.equal(secretReads, 0);
    } finally {
      dnsAgent.destroy();
    }
  } finally {
    agent.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

await check("patched image processing and mail APIs preserve maintained operations", async () => {
  const sharp = api("sharp");
  const output = await sharp(
    Buffer.from('<svg width="20" height="10"><rect width="20" height="10" fill="green"/></svg>'),
  )
    .resize(10, 5)
    .png()
    .toBuffer();
  const metadata = await sharp(output).metadata();
  assert.equal(metadata.width, 10);
  assert.equal(metadata.height, 5);
  const transport = api("nodemailer").createTransport({
    jsonTransport: true,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  const message = await transport.sendMail({
    from: "test@example.org",
    to: "recipient@example.org",
    subject: "Grüße",
    html: "<p>Safe message</p>",
  });
  assert.equal(JSON.parse(message.message).subject, "Grüße");
  const streamTransport = api("nodemailer").createTransport({
    streamTransport: true,
    buffer: true,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  await assert.rejects(
    streamTransport.sendMail({ from: "test@example.org", to: "recipient@example.org", raw: { path: "/etc/passwd" } }),
  );
});

await check("streamed JSON preserves hostile property names as data and bounds nested parser/filter work", async () => {
  const { pipeline } = await import("node:stream/promises");
  const { Readable, Writable } = await import("node:stream");
  const assemblerRequire = createRequire(join(root, "package.json"));
  const streamJson = assemblerRequire("stream-json");
  assert.throws(() => assemblerRequire.resolve("stream-json/jsonc/Parser.js"), { code: "MODULE_NOT_FOUND" });
  await assert.rejects(
    pipeline(
      Readable.from(['{/* comment */"value":1}']),
      streamJson.parser(),
      new Writable({
        objectMode: true,
        write(_chunk, _encoding, done) {
          done();
        },
      }),
    ),
    /Parser/,
  );
  const Assembler = assemblerRequire("stream-json/Assembler.js");
  const assembler = new Assembler();
  const parser = streamJson.parser();
  assembler.connectTo(parser);
  await pipeline(
    Readable.from(['{"__proto__":{"polluted":true},"value":1}']),
    parser,
    new Writable({
      objectMode: true,
      write(_chunk, _encoding, done) {
        done();
      },
    }),
  );
  assert.ok(Object.hasOwn(assembler.current, "__proto__"));
  assert.equal(assembler.current.polluted, undefined);
  assert.equal(assembler.current.value, 1);
  await assert.rejects(
    pipeline(
      Readable.from(["[".repeat(140) + "0" + "]".repeat(140)]),
      streamJson.parser(),
      new Writable({
        objectMode: true,
        write(_chunk, _encoding, done) {
          done();
        },
      }),
    ),
    /nesting limit/,
  );
});

await check("deepmerge preserves hostile property names as own data without prototype poisoning", () => {
  const module = createRequire("/directus/node_modules/.pnpm/deepmerge@4.3.1/node_modules/deepmerge/package.json");
  const merge = module("./dist/cjs.js");
  const hostile = JSON.parse('{"__proto__":{"isAdmin":true},"ok":1}');
  for (const result of [merge(hostile, { extra: 2 }), merge(Object.create(null), hostile)]) {
    assert.equal(Object.getPrototypeOf(result), Object.prototype);
    assert.equal(result.isAdmin, undefined);
    assert.equal(Object.hasOwn(result, "__proto__"), true);
    assert.deepEqual(result.__proto__, { isAdmin: true });
    assert.equal(result.ok, 1);
  }
  assert.deepEqual(merge({ items: [1], nested: { a: 1 } }, { items: [2], nested: { b: 2 } }), {
    items: [1, 2],
    nested: { a: 1, b: 2 },
  });
});

await check("the replacement tar extracts a gzipped extension archive using the Directus API contract", async () => {
  const { create, extract } = await import("tar");
  const directory = mkdtempSync(join(tmpdir(), "slk-extension-archive-"));
  try {
    const archive = join(directory, "extension.tgz");
    const output = join(directory, "output");
    const manifest = JSON.stringify({ name: "slk-test-extension", version: "1.0.0" });
    mkdirSync(join(directory, "package"));
    mkdirSync(output);
    writeFileSync(join(directory, "package", "package.json"), manifest);
    await create({ cwd: directory, file: archive, gzip: true }, ["package"]);
    await extract({ file: archive, cwd: output });
    assert.equal(readFileSync(join(output, "package", "package.json"), "utf8"), manifest);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

await check("archiver-utils expands extension files and respects ignored directories with glob 15", () => {
  const files = require("/directus/node_modules/.pnpm/archiver-utils@5.0.2/node_modules/archiver-utils/file.js");
  const cwd = mkdtempSync(join(tmpdir(), "slk-archive-files-"));
  try {
    mkdirSync(join(cwd, "excluded"));
    writeFileSync(join(cwd, "package.json"), "{}");
    writeFileSync(join(cwd, "excluded", "package.json"), "{}");
    assert.deepEqual(files.expand({ cwd, ignore: "excluded/**" }, "**/*.json"), ["package.json"]);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

await check("legacy glob retains the reviewed v7 ignore implementation", () => {
  const directory = "/directus/node_modules/.pnpm/glob@7.2.3/node_modules/glob";
  const hashes = {
    "common.js": "b867e089ab5d4ab19a83e5b34da3dd7f4018fdf255fcacc681aab87d41dc77e8",
    "glob.js": "b8f35657ca927593d0f9e1aae3a8cfe9c33c697bf3c5733c2f6727f25ae25be1",
    "sync.js": "0f61227f4b55297f1ad16798c53e6a6dd55d633856f153133716413b7c5f61ad",
  };
  // v7 compiles ignore patterns directly in common.js. The reviewed advisory
  // concerns the later implementation that rebases absolute ignores on root/cwd.
  for (const [file, hash] of Object.entries(hashes)) {
    assert.equal(
      createHash("sha256")
        .update(readFileSync(join(directory, file)))
        .digest("hex"),
      hash,
      file,
    );
  }
});

await check("patched DOM traversal works with legacy HTML nodes, CSS selection and SVG optimization", async () => {
  const selector = createRequire("/directus/node_modules/.pnpm/css-select@5.2.2/node_modules/css-select/package.json");
  const { parse, stringify } = selector("css-what");
  const dom = selector("domutils");
  const legacy = createRequire("/directus/node_modules/.pnpm/htmlparser2@8.0.2/node_modules/htmlparser2/package.json");
  const document = legacy("htmlparser2").parseDocument('<svg><g data-kind="label"></g></svg>');
  const label = document.children[0].children[0];
  assert.equal(dom.getElementsByTagName("g", document.children)[0], label);
  assert.equal(selector("css-select").selectOne("g[data-kind=label]", document.children), label);
  const rule = "svg > g[data-kind='label']";
  assert.deepEqual(parse(stringify(parse(rule))), parse(rule));
  assert.equal(typeof selector("css-select").compile(rule), "function");

  const runtime = createRequire("/opt/slk-directus-runtime-security/package.json");
  const { optimize } = runtime("slk-svgo-4");
  const input =
    '<svg xmlns="http://www.w3.org/2000/svg"><style>.label{fill:red}</style><path class="label" d="M0 0h5v5z"/></svg>';
  assert.match(optimize(input).data, /<svg/);
});

await check("Directus parses quoted CSV and Knex loads the patched MySQL driver offline", async () => {
  const csv = api("papaparse");
  const parsed = csv.parse('name,city\n"Lee, Jo","Köln"', { header: true });
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.data, [{ name: "Lee, Jo", city: "Köln" }]);
  const knex = api("knex")({ client: "mysql2" });
  try {
    assert.equal(knex.client._driver(), api("mysql2"));
    assert.equal(typeof api("mysql2").createConnection, "function");
    assert.deepEqual(knex("probe").where("id", 1).toSQL().bindings, [1]);
  } finally {
    await knex.destroy();
  }
});

await check("Knex constructs the patched SQL Server driver and compiles a query offline", async () => {
  // Exercise driver construction and SQL compilation only. Never open a connection.
  const knex = api("knex")({ client: "mssql" });
  try {
    const driver = knex.client._driver();
    assert.equal(driver, api("tedious"));
    assert.equal(typeof driver.Request, "function");
    const connection = new driver.Connection({ server: "localhost", options: { encrypt: true } });
    connection.close();
    assert.equal(knex("probe").select("id").toSQL().sql, "select [id] from [probe]");
  } finally {
    await knex.destroy();
  }
});

await check("every bundled vulnerable-library location resolves to the reviewed replacement", async () => {
  const { readdirSync } = await import("node:fs");
  for (const { name, original, version } of dependencyReplacements) {
    const prefix = `${name.replace("/", "+")}@${original}`;
    const entries = readdirSync("/directus/node_modules/.pnpm").filter(
      (entry) => entry === prefix || entry.startsWith(prefix + "_"),
    );
    assert.ok(entries.length);
    for (const entry of entries)
      assert.equal(
        JSON.parse(readFileSync(`/directus/node_modules/.pnpm/${entry}/node_modules/${name}/package.json`, "utf8"))
          .version,
        version,
      );
  }
  assert.equal(typeof api("@braintrust/otel").BraintrustSpanProcessor, "function");
  assert.equal(typeof api("tedious").Connection, "function");
  const proxy = api("proxy-addr");
  assert.equal(proxy.compile("::ffff:10.0.0.0/8")("203.0.113.1"), false);
  const replacement = createRequire("/opt/slk-directus-runtime-security/package.json");
  const semver = replacement("semver");
  assert.equal(semver.satisfies("11.17.4", "^11.0.0"), true);
  assert.equal(semver.satisfies("12.0.0", "^11.0.0"), false);
  const git = replacement("simple-git").simpleGit();
  assert.equal(typeof (await git.version()).installed, "boolean");
  const unsafeVisual = replacement("simple-git")
    .simpleGit()
    .env({ ...process.env, VISUAL: "echo unsafe" });
  await assert.rejects(unsafeVisual.raw(["var", "GIT_EDITOR"]), /unsafe|allowUnsafeEditor/i);
  await assert.rejects(
    git.raw(["-c", "trailer.test.cmd=echo unsafe", "interpret-trailers"]),
    /unsafe|allowUnsafeCommandBinaries/i,
  );
});
console.info(`Pinned Directus image: ${passed}/${passed} security regressions passed`);

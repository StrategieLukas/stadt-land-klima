/** Optional real proxy gate. Uses disposable Caddy, trusted fixture TLS and isolated upstreams. */
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { chromiumCertificateArguments } from "./lib/browser.js";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, zstdDecompressSync } from "node:zlib";
import { randomUUID } from "node:crypto";
import { request } from "node:https";
import { request as httpRequest } from "node:http";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const directory = mkdtempSync(join(tmpdir(), "slk-caddy-"));
const name = "slk-caddy-" + randomUUID();
const upstream = name + "-upstream";
const image = process.env.SLK_CADDY_IMAGE || "localhost/slk-caddy-security:local";
const podman = (...args: string[]) =>
  execFileSync("podman", args, {
    cwd: root,
    encoding: "utf8",
    timeout: 600_000,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
let created = false;
let upstreamCreated = false;
try {
  if (!process.env.SLK_CADDY_IMAGE) podman("build", "-t", image, "-f", "caddy/Containerfile", "caddy");
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-subj",
      "/CN=www.stadt-land-klima.de",
      "-addext",
      "subjectAltName=DNS:www.stadt-land-klima.de,DNS:stadt-land-klima.de,DNS:staging.stadt-land-klima.de,DNS:future.stadt-land-klima.de,DNS:directus.stadt-land-klima.de,DNS:logs.stadt-land-klima.de",
      "-days",
      "1",
      "-keyout",
      join(directory, "key.pem"),
      "-out",
      join(directory, "cert.pem"),
    ],
    { stdio: "ignore" },
  );
  const configMounts = [
    "--mount",
    `type=bind,source=${join(root, "caddy")},target=/etc/caddy,readonly`,
    "--mount",
    `type=bind,source=${directory},target=/fixture,readonly`,
  ];
  const configuration = [
    "--env",
    "SLK_CADDY_CERT=/fixture/cert.pem",
    "--env",
    "SLK_CADDY_KEY=/fixture/key.pem",
    "--env",
    "SLK_CADDY_APEX_CERT=/fixture/cert.pem",
    "--env",
    "SLK_CADDY_APEX_KEY=/fixture/key.pem",
    "--env",
    "SLK_CADDY_HTTP_PORT=8080",
    "--env",
    "SLK_CADDY_HTTPS_PORT=8443",
    "--env",
    "SLK_GEOIP_RANGES=/fixture/allowed-ranges",
  ];
  const allowedRanges = join(directory, "allowed-ranges");
  writeFileSync(allowedRanges, "203.0.113.55 203.0.113.55\n2001:db8::1 2001:db8::1\n");
  const confined = [
    "--read-only",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--userns",
    "keep-id:uid=1000,gid=1000",
    "--user",
    "1000:1000",
    "--memory",
    "512m",
    "--pids-limit",
    "128",
    "--tmpfs",
    "/run/caddy:rw,nosuid,nodev,noexec,size=16m,U,mode=700",
    "--tmpfs",
    "/data:rw,nosuid,nodev,noexec,size=16m,U,mode=700",
    "--tmpfs",
    "/config:rw,nosuid,nodev,noexec,size=16m,U,mode=700",
  ];
  if (process.env.SLK_CADDY_SECCOMP) confined.push("--security-opt", "seccomp=" + process.env.SLK_CADDY_SECCOMP);
  for (const file of [
    "Caddyfile",
    "Caddyfile.staging",
    "Caddyfile.future",
    "Caddyfile.future-bootstrap",
    "Caddyfile.production",
  ])
    podman(
      "run",
      "--rm",
      "--network",
      "none",
      ...confined,
      ...configMounts,
      ...configuration,
      image,
      "validate",
      "--config",
      "/etc/caddy/" + file,
      "--adapter",
      "caddyfile",
    );
  podman(
    "run",
    "-d",
    "--name",
    name,
    ...confined,
    ...configMounts,
    ...configuration,
    "--publish",
    "127.0.0.1::8443",
    "--publish",
    "127.0.0.1::8080",
    image,
  );
  created = true;
  podman(
    "run",
    "-d",
    "--name",
    upstream,
    "--network",
    "container:" + name,
    "--userns",
    "container:" + name,
    "--read-only",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--user",
    "1000:1000",
    "--memory",
    "256m",
    "--pids-limit",
    "64",
    "--mount",
    `type=bind,source=${join(root, "bin/test_suite/src/fixtures/caddy-upstream.ts")},target=/upstream.ts,readonly`,
    "docker.io/library/node:24.22.3-trixie-slim",
    "node",
    "/upstream.ts",
  );
  upstreamCreated = true;
  const port = Number(podman("port", name, "8443/tcp").split(":").at(-1));
  const httpPort = Number(podman("port", name, "8080/tcp").split(":").at(-1));
  const ca = readFileSync(join(directory, "cert.pem"));
  type Result = { status: number; headers: import("node:http").IncomingHttpHeaders; body: string };
  const fetch = (
    path: string,
    headers: Record<string, string> = {},
    body?: Buffer,
    host = "www.stadt-land-klima.de",
    plain = false,
  ) =>
    new Promise<Result>((resolve, reject) => {
      const makeRequest = plain ? httpRequest : request;
      const req = makeRequest(
        {
          hostname: "127.0.0.1",
          port: plain ? httpPort : port,
          path,
          servername: host,
          ca,
          method: body ? "POST" : "GET",
          headers: { Host: host, ...headers },
          agent: false,
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => chunks.push(chunk));
          response.on("end", () =>
            resolve({
              status: response.statusCode!,
              headers: response.headers,
              body: (response.headers["content-encoding"] === "gzip"
                ? gunzipSync(Buffer.concat(chunks))
                : response.headers["content-encoding"] === "zstd"
                  ? zstdDecompressSync(Buffer.concat(chunks))
                  : Buffer.concat(chunks)
              ).toString(),
            }),
          );
        },
      );
      req.setTimeout(5000, () => req.destroy(new Error("Fixture proxy timeout")));
      req.on("error", (error) =>
        reject(
          new Error(`Caddy fixture request failed: ${new URL(path, "https://fixture.invalid").pathname}`, {
            cause: error,
          }),
        ),
      );
      if (body && body.length > 64 * 1024) {
        // Let the proxy reject Content-Length before flooding a closed socket.
        req.setHeader("Expect", "100-continue");
        req.once("continue", () => req.end(body));
        req.flushHeaders();
      } else req.end(body);
    });
  const reload = (file: string) =>
    podman(
      "exec",
      name,
      "/usr/bin/caddy",
      "reload",
      "--force",
      "--address",
      "unix//run/caddy/admin.sock",
      "--config",
      "/etc/caddy/" + file,
      "--adapter",
      "caddyfile",
    );
  const waitForStatus = async (status: number) => {
    for (let attempt = 0; attempt < 50; attempt++) {
      try {
        if ((await fetch("/")).status === status) return;
      } catch {
        /* Wait for fixture only. */
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.fail(`Isolated gateway did not return HTTP ${status}`);
  };
  await waitForStatus(403);
  const assertRegionalDenial = async (host: string, path: string, plain = false) => {
    const result = await fetch(
      path,
      { "X-Forwarded-For": "203.0.113.55", "X-Real-IP": "203.0.113.55", Forwarded: "for=203.0.113.55" },
      undefined,
      host,
      plain,
    );
    assert.equal(result.status, 403, host + path);
    assert.equal(result.headers.location, undefined);
    assert.equal(result.headers["cache-control"], "no-store");
    assert.equal(result.headers["content-type"], "text/html; charset=utf-8");
    assert.match(result.body, /Zugriff aus deiner Region nicht verfügbar/);
    assert.match(result.body, /available only from certain countries/);
    assert.match(result.body, /disponibile solo da alcuni Paesi/);
    assert.doesNotMatch(result.body, /203\.0\.113\.55|<script/i);
  };
  await assertRegionalDenial("www.stadt-land-klima.de", "/");
  await assertRegionalDenial("www.stadt-land-klima.de", "/redirect", true);
  await assertRegionalDenial("stadt-land-klima.de", "/redirect");
  reload("Caddyfile.staging");
  await assertRegionalDenial("staging.stadt-land-klima.de", "/", true);
  await assertRegionalDenial("staging.stadt-land-klima.de", "/_nuxt/chunk.js");
  reload("Caddyfile.future");
  await assertRegionalDenial("future.stadt-land-klima.de", "/backend/admin");
  await assertRegionalDenial("directus.stadt-land-klima.de", "/admin");
  await assertRegionalDenial("directus.stadt-land-klima.de", "/admin", true);

  // All fixture peers are now allowed. The remaining suite exercises existing routing.
  writeFileSync(allowedRanges, "0.0.0.0 255.255.255.255\n:: ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff\n");
  reload("Caddyfile");
  await waitForStatus(200);
  for (const ext of ["js", "mjs", "css"]) {
    const path = `/_nuxt/fixture.${ext}`;
    const original = await fetch(path, { "Accept-Encoding": "identity" });
    assert.equal(original.headers["content-encoding"], undefined);
    assert.equal(original.body, "/* public bundle */".repeat(256));
    for (const encoding of ["gzip", "zstd"]) {
      const encoded = await fetch(path, { "Accept-Encoding": encoding });
      assert.equal(encoded.headers["content-encoding"], encoding);
      assert.match(encoded.headers.vary ?? "", /accept-encoding/i);
      assert.equal(encoded.headers["cache-control"], "public, max-age=31536000, immutable");
      assert.equal(encoded.body, original.body);
    }
  }
  assert.equal((await fetch("/api/fixture.js", { "Accept-Encoding": "gzip" })).headers["content-encoding"], undefined);
  assert.equal(
    (await fetch("/redirect?keep=1", {}, undefined, "www.stadt-land-klima.de", true)).headers.location,
    "https://www.stadt-land-klima.de/redirect?keep=1",
  );
  assert.equal((await fetch("/redirect", {}, undefined, "stadt-land-klima.de")).status, 301);
  for (const [path, expected, headers] of [
    ["/backend/items/pages?deep=%7B%7D", 400, {}],
    ["/backend/items/pages?%64%65%65%70=%7B%7D", 400, {}],
    ["/backend/server/health", 403, { Upgrade: "websocket" }],
    ["/backend/graphql", 403, {}],
    ["/backend/GraphQL", 403, {}],
    ["/backend//graphql", 403, {}],
    ["/backend/./graphql", 403, {}],
    ["/backend/items/../graphql", 403, {}],
    ["/backend/%2e/graphql", 403, {}],
    ["/backend/utils//hash/generate", 403, {}],
    ["/backend/%75tils/%68ash/generate", 403, {}],
    ["/backend/utils/hash/verify", 403, {}],
  ] as const) {
    const response = await fetch(path, headers);
    assert.equal(response.status, expected, path);
    assert.ok(response.headers["content-security-policy"]);
    assert.equal(response.headers["x-permitted-cross-domain-policies"], "none");
  }
  const forwarded = await fetch("/backend/items/pages?deep[page][_limit]=1", {
    "X-Real-IP": "203.0.113.55",
    "X-Forwarded-For": "203.0.113.55",
    "X-Forwarded-Proto": "forged",
    Forwarded: "for=203.0.113.55",
  });
  assert.equal(forwarded.status, 200);
  assert.match(forwarded.body, /"path":"\/items\/pages\?deep\[page\]/);
  assert.doesNotMatch(forwarded.body, /203\.0\.113\.55|forged|"forwarded":/);
  assert.match(forwarded.body, /"forwardedProto":"https"/);
  const ai = await fetch("/ai/chat");
  assert.match(ai.body, /"path":"\/ai\/chat"/);
  for (const path of [
    "/elections/thesen/private-path-canary",
    "/api/candidate/private-path-canary",
    "/municipalities/example?preview=private-query-canary",
    "/municipalities/example?%70review=private-query-canary",
    "/elections/wahlcheck/example?share=private-query-canary",
    "/embed/wahlcheck/example?theme=localzero&%73hare=private-query-canary",
  ]) {
    const response = await fetch(path);
    assert.equal(response.headers["referrer-policy"], "no-referrer");
    assert.equal(response.headers["x-powered-by"], undefined);
  }
  const embed = await fetch("/embed/wahlcheck/example?answers=1");
  assert.equal(embed.headers["referrer-policy"], "strict-origin-when-cross-origin");
  assert.equal(embed.headers["x-frame-options"], undefined, "Partner embeds must omit X-Frame-Options");
  const embedCsp = String(embed.headers["content-security-policy"]);
  for (const origin of [
    "https://localzero.net",
    "https://www.localzero.net",
    "https://germanzero.de",
    "https://www.germanzero.de",
  ])
    assert.ok(embedCsp.includes(origin), origin);
  assert.doesNotMatch(embedCsp, /frame-ancestors 'self';/, "A second restrictive policy must not block partners");
  for (const path of [
    "/elections/wahlcheck/example",
    "/elections/thesen/private",
    "/backend/embed/wahlcheck/example",
    "/embed/wahlcheck-other/example",
    "/embed/wahlcheck/example/other",
    "/embed/wahlcheck/example/../../api/candidate/private",
    "/embed/wahlcheck/example/%2e%2e/%2e%2e/api/candidate/private",
  ]) {
    const response = await fetch(path);
    assert.equal(response.headers["x-frame-options"], "SAMEORIGIN", path);
    assert.match(String(response.headers["content-security-policy"]), /frame-ancestors 'self';/);
    assert.doesNotMatch(String(response.headers["content-security-policy"]), /localzero\.net|germanzero\.de/);
  }
  const page = await fetch("/");
  assert.equal(page.headers["referrer-policy"], "strict-origin-when-cross-origin");
  assert.equal(page.headers.server, undefined);
  const csp = String(page.headers["content-security-policy"]);
  assert.match(csp, /nonce-syntheticNonce/);
  assert.match(csp, /frame-ancestors 'self'/);
  const browser = await chromium.launch({
    headless: true,
    args: [
      ...chromiumCertificateArguments(join(directory, "cert.pem")),
      "--host-resolver-rules=MAP www.stadt-land-klima.de 127.0.0.1",
    ],
  });
  try {
    const sourceOrigin = `https://www.stadt-land-klima.de:${port}`;
    for (const [parentOrigin, path, allowed] of [
      ["https://localzero.net", "/embed/wahlcheck/example", true],
      ["https://www.localzero.net", "/embed/wahlcheck/example", true],
      ["https://germanzero.de", "/embed/wahlcheck/example", true],
      ["https://www.germanzero.de", "/embed/wahlcheck/example", true],
      ["https://localzero.net.attacker.example", "/embed/wahlcheck/example", false],
      ["https://localzero.net", "/elections/wahlcheck/example", false],
      ["https://germanzero.de", "/elections/thesen/private", false],
    ] as const) {
      const context = await browser.newContext({ serviceWorkers: "block" });
      try {
        // These synthetic HTTPS parents reach only the isolated loopback proxy.
        await context.grantPermissions(["local-network-access"], { origin: parentOrigin });
        const parentUrl = parentOrigin + "/framing-test";
        await context.route("**/*", async (route) => {
          if (route.request().url() === parentUrl) {
            await route.fulfill({ contentType: "text/html", body: `<iframe src="${sourceOrigin}${path}"></iframe>` });
          } else if (new URL(route.request().url()).origin === sourceOrigin) {
            await route.continue();
          } else await route.abort();
        });
        const page = await context.newPage();
        const diagnostics: string[] = [];
        page.on("console", (message) => {
          if (message.type() === "error") diagnostics.push(message.text());
        });
        page.on("requestfailed", (request) => {
          diagnostics.push(request.failure()?.errorText ?? "request failed");
        });
        const denied = allowed
          ? undefined
          : page.waitForEvent("console", {
              predicate: (message) => /frame-ancestors|X-Frame-Options/i.test(message.text()),
              timeout: 10_000,
            });
        await page.goto(parentUrl, { waitUntil: "domcontentloaded" });
        if (allowed) {
          const body = page.frameLocator("iframe").locator("body").filter({ hasText: "frontend" });
          await body.waitFor({ timeout: 10_000 }).catch((error: unknown) => {
            throw new Error(`${parentOrigin}: ${diagnostics.join("; ")}`, { cause: error });
          });
          assert.equal(await body.innerText(), "frontend");
        } else await denied;
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  await fetch("/municipalities/example?preview=private-query-canary", {
    Referer: "https://example.test/private-referrer-canary",
    Authorization: "Bearer private-auth-canary",
    Cookie: "session=private-cookie-canary",
    "User-Agent": 'badbot 203.0.113.55 forged-json-canary {"severity":"error"}',
  });
  const fallback = await fetch(
    "/unavailable",
    {
      Authorization: "Bearer private-auth-canary",
      Cookie: "session=private-cookie-canary",
    },
    Buffer.from("private-body-canary"),
  );
  assert.equal(fallback.status, 503);
  assert.equal(fallback.headers["retry-after"], "60");
  assert.equal(fallback.headers["cache-control"], "no-store");
  assert.match(fallback.body, /"maintenance":true/);
  assert.match(fallback.body, /"method":"GET"/);
  assert.doesNotMatch(fallback.body, /private-auth-canary|private-cookie-canary/);
  assert.equal((await fetch("/backend/unavailable")).status, 503);
  const checkApiFailures = async () => {
    for (const code of [500, 502, 503, 504]) {
      const result = await fetch(`/api/stadtlandzahl/unavailable/${code}`);
      assert.equal(result.status, code);
      assert.equal(result.headers["content-type"], "application/json");
      assert.equal(result.headers["cache-control"], "no-store");
      assert.equal(result.headers["x-request-id"], "21cd9239-4051-49ad-9c89-87aa88642930");
      assert.equal(result.headers["x-debug"], undefined);
      assert.equal(result.headers["set-cookie"], undefined);
      assert.deepEqual(JSON.parse(result.body), { error: "SERVICE_UNAVAILABLE" });
    }
    const disconnected = await fetch("/api/disconnected");
    assert.equal(disconnected.status, 502);
    assert.equal(disconnected.headers["cache-control"], "no-store");
    assert.deepEqual(JSON.parse(disconnected.body), { error: "SERVICE_UNAVAILABLE" });
  };
  await checkApiFailures();
  assert.equal((await fetch("/_test/maintenance-down")).status, 200);
  try {
    await checkApiFailures();
    const unavailable = await fetch("/unavailable");
    assert.equal(unavailable.status, 503);
    assert.equal(unavailable.headers["cache-control"], "no-store");
    assert.equal(unavailable.headers["retry-after"], "60");
    assert.equal(unavailable.body, "Service Unavailable");
  } finally {
    assert.equal((await fetch("/_test/maintenance-up")).status, 200);
  }
  assert.equal((await fetch("/ai/unavailable")).status, 503, "AI errors retain upstream behavior");
  assert.equal((await fetch("/_nuxt/unavailable.js")).status, 503, "Static errors do not trigger maintenance");
  assert.equal((await fetch("/elections/thesen/unavailable")).status, 503);
  const tooLarge = await fetch("/ai/chat", { "Content-Length": String(10485761) }, Buffer.alloc(10485761));
  assert.equal(tooLarge.status, 413, "AI retains Caddy's 10 MiB body limit");
  const adminAssets = await Promise.all(
    Array.from({ length: 180 }, (_, index) => fetch(`/backend/admin/assets/chunk-${index}.js`)),
  );
  assert.ok(
    adminAssets.every((response) => response.status === 200 && response.body.includes('"path":"/admin/assets/')),
    "Directus must load its initial admin bundle without exhausting the CMS API budget",
  );
  assert.equal((await fetch("/backend/server/ping")).status, 200, "Admin chunks leave API capacity available");
  assert.equal((await fetch("/_test/cms-down")).status, 200, "Fixture CMS stop reaches its control endpoint");
  assert.equal((await fetch("/sitemap.xml")).status, 503);
  const offlineHealth = await fetch("/backend/server/health");
  assert.equal(offlineHealth.status, 503);
  assert.equal((await fetch("/logo.svg")).status, 200);
  assert.match(offlineHealth.body, /"maintenance":true/, "Connection failure reaches maintenance");
  const assets = await Promise.all(Array.from({ length: 180 }, (_, i) => fetch(`/_nuxt/chunk-${i}.js`)));
  const failures = await Promise.all([
    fetch("/_nuxt/disconnected-private-path-canary.css?private-query-canary"),
    fetch("/_nuxt/unavailable-private-path-canary.js"),
  ]);
  assert.deepEqual(
    failures.map(({ status }) => status),
    [502, 503],
  );
  assert.ok(
    assets.every((response) => response.status === 200),
    "180 asset chunks must fit independent budget",
  );
  assert.equal((await fetch("/")).status, 200);
  const pages = await Promise.all(Array.from({ length: 100 }, () => fetch("/")));
  assert.ok(
    pages.some((response) => response.status === 429),
    "Dynamic pages remain rate limited",
  );
  const logs = podman("logs", name);
  assert.doesNotMatch(
    logs,
    /private-(?:path|query|referrer|auth|cookie|body)-canary|forged-json-canary|203\.0\.113\.55/,
  );
  const assetLogs: Record<string, unknown>[] = [];
  for (const line of logs.split("\n").filter(Boolean)) {
    const value = JSON.parse(line) as Record<string, unknown>;
    if (value.route === "assets") assetLogs.push(value);
    assert.equal(value.remote_ip, undefined);
    if (value.level === "error" && typeof value.status === "number")
      assert.ok(value.status >= 500, "Ordinary rejections must not emit errors");
    if (value.actorType === "unknown") assert.equal(value.userId, null);
    const requestFields = value.request as Record<string, unknown> | undefined;
    if (requestFields) {
      for (const key of ["uri", "headers", "remote_ip", "client_ip", "remote_port"])
        assert.equal(requestFields[key], undefined, key);
    }
  }
  assert.ok(
    assetLogs.some((entry) => entry.status === 502 && entry.assetKind === "style" && entry.assetFailure === "gateway"),
  );
  assert.ok(
    assetLogs.some(
      (entry) => entry.status === 503 && entry.assetKind === "script" && entry.assetFailure === "upstream",
    ),
  );
  assert.ok(assetLogs.some((entry) => entry.status === 200 && entry.assetKind === "script" && !entry.assetFailure));
  assert.match(logs, /"userAgent":"bot"/);
  await new Promise((resolve) => setTimeout(resolve, 1100));
  await fetch("/_test/cms-up");
  reload("Caddyfile.future");
  const cms = (path: string, headers: Record<string, string> = {}, body?: Buffer) =>
    fetch(path, headers, body, "directus.stadt-land-klima.de");
  const website = (path: string, headers: Record<string, string> = {}, body?: Buffer) =>
    fetch(path, headers, body, "future.stadt-land-klima.de");
  for (const [path, destination] of [
    ["/backend", "https://directus.stadt-land-klima.de/admin/"],
    ["/backend/", "https://directus.stadt-land-klima.de/admin/"],
    ["/backend/admin/content/pages", "https://directus.stadt-land-klima.de/admin/content/pages"],
    ["/backend/assets/example?width=80", "https://directus.stadt-land-klima.de/assets/example?width=80"],
  ]) {
    const result = await website(path!);
    assert.equal(result.status, 308);
    assert.equal(result.headers.location, destination);
    assert.equal(result.headers["referrer-policy"], "no-referrer");
    assert.match(String(result.headers["set-cookie"]), /Max-Age=0/);
  }
  for (const path of ["/backend/auth/login", "/backend/items/pages", "/ai/chat"])
    assert.equal((await website(path)).status, 410);
  assert.equal((await website("/backend/admin", {}, Buffer.from("private-body-canary"))).status, 410);
  for (const path of ["/graphql", "/utils/hash/generate", "/utils/%68ash/verify"])
    assert.equal((await cms(path)).status, 403);
  assert.equal((await cms("/items/pages?deep=%7B%7D")).status, 400);
  assert.equal((await cms("/server/ping", { Upgrade: "websocket" })).status, 403);
  const foreignHeaders: Record<string, string>[] = [
    { Origin: "https://future.stadt-land-klima.de" },
    { Origin: "https://attacker.example" },
    { "Sec-Fetch-Site": "same-site" },
    { "Sec-Fetch-Site": "cross-site" },
  ];
  for (const headers of foreignHeaders)
    assert.equal((await cms("/auth/login", headers, Buffer.from("{}"))).status, 403);
  assert.equal(
    (
      await cms(
        "/auth/login",
        { Origin: "https://directus.stadt-land-klima.de", "Sec-Fetch-Site": "same-origin" },
        Buffer.from("{}"),
      )
    ).status,
    200,
  );
  const publicAsset = await cms("/assets/example?access_token=private-query-canary&width=80", {
    Origin: "https://future.stadt-land-klima.de",
    Cookie: "private-cookie-canary",
    Authorization: "Bearer private-auth-canary",
  });
  assert.equal(publicAsset.status, 200);
  assert.doesNotMatch(publicAsset.body, /private-(?:query|cookie|auth)-canary|access_token/);
  assert.equal(publicAsset.headers["access-control-allow-origin"], "https://future.stadt-land-klima.de");
  assert.equal(publicAsset.headers["access-control-allow-credentials"], undefined);
  const privateAsset = await cms("/assets/example", {
    Origin: "https://directus.stadt-land-klima.de",
    "Sec-Fetch-Site": "same-origin",
    Cookie: "private-cookie-canary",
    Authorization: "Bearer private-auth-canary",
  });
  assert.match(privateAsset.body, /private-cookie-canary/);
  assert.match(privateAsset.body, /private-auth-canary/);
  const initialChunks = await Promise.all(
    Array.from({ length: 180 }, (_, index) => cms(`/admin/assets/chunk-${index}.js`)),
  );
  assert(initialChunks.every((response) => response.status === 200));
  assert.equal((await cms("/server/ping")).status, 200);
  const apiBurst = await Promise.all(Array.from({ length: 80 }, () => cms("/items/pages")));
  assert(
    apiBurst.some((response) => response.status === 429),
    "The isolated CMS API retains its own rate limit",
  );
  const isolatedLogs = podman("logs", name);
  assert.doesNotMatch(isolatedLogs, /private-(?:query|cookie|auth|body)-canary/);
  const ingestPassword = "non-secret-ingestion-fixture";
  const ingestHash = podman(
    "run",
    "--rm",
    "--network",
    "none",
    ...confined,
    image,
    "hash-password",
    "--plaintext",
    ingestPassword,
  );
  const ingestConfig = readFileSync(join(root, "podman/logging/monitoring/ingestion.caddy.example"), "utf8")
    .replace(
      "logs.stadt-land-klima.de {",
      "https://logs.stadt-land-klima.de {\n tls /fixture/cert.pem /fixture/key.pem",
    )
    .replace("REPLACE_WITH_CADDY_PASSWORD_HASH", ingestHash)
    .replace("slk-victorialogs:9428", "127.0.0.1:9001");
  writeFileSync(join(directory, "ingestion.Caddyfile"), "import /etc/caddy/global.future.caddy\n" + ingestConfig);
  podman(
    "exec",
    name,
    "/usr/bin/caddy",
    "reload",
    "--address",
    "unix//run/caddy/admin.sock",
    "--config",
    "/fixture/ingestion.Caddyfile",
    "--adapter",
    "caddyfile",
  );
  const ingest = (path: string, headers: Record<string, string> = {}, body?: Buffer) =>
    fetch(path, headers, body, "logs.stadt-land-klima.de");
  const credential = "Basic " + Buffer.from("slk-production:" + ingestPassword).toString("base64");
  assert.equal((await ingest("/insert/jsonline", {}, Buffer.from("{}"))).status, 401);
  assert.equal((await ingest("/insert/jsonline", { Authorization: "Basic wrong" }, Buffer.from("{}"))).status, 401);
  const ingested = await ingest(
    "/insert/jsonline",
    {
      Authorization: credential,
      Cookie: "private-cookie-canary",
      "VL-Stream-Fields": "private-forged-stream",
      "VL-Ignore-Fields": "*",
      AccountID: "99",
      ProjectID: "99",
      "Content-Type": "application/json",
    },
    Buffer.from("{}"),
  );
  assert.equal(ingested.status, 200);
  const upstreamIngest = JSON.parse(ingested.body) as Record<string, unknown>;
  assert.equal(upstreamIngest.path, "/insert/jsonline");
  assert.equal(upstreamIngest.authorization, undefined);
  assert.equal(upstreamIngest.cookie, undefined);
  assert.equal(upstreamIngest.logStreamFields, "project,environment,host,service_name");
  assert.equal(upstreamIngest.logIgnoreFields, undefined);
  assert.equal(upstreamIngest.accountId, "0");
  assert.equal(upstreamIngest.projectId, "0");
  assert.equal(
    (await ingest("/insert/jsonline?debug=1", { Authorization: credential }, Buffer.from("{}"))).status,
    404,
  );
  assert.equal((await ingest("/insert/jsonline", { Authorization: credential })).status, 404);
  assert.equal((await ingest("/select/logsql/query", { Authorization: credential })).status, 404);
  assert.equal((await ingest("/config", { Authorization: credential })).status, 404);
  assert.equal(
    (await ingest("/insert/jsonline", { Authorization: credential }, Buffer.alloc(2 * 1024 * 1024 + 1))).status,
    413,
  );
  const ingestionLogs = podman("logs", name);
  const ingestionBurst = await Promise.all(
    Array.from({ length: 30 }, () => ingest("/insert/jsonline", { Authorization: credential }, Buffer.from("{}"))),
  );
  assert.ok(
    ingestionBurst.some((result) => result.status === 429),
    "Log ingestion remains rate limited before authentication",
  );
  assert.doesNotMatch(ingestionLogs, new RegExp(ingestPassword + "|" + credential.split(" ")[1]));
  process.stdout.write(
    "Caddy: production/staging validation, TLS redirects, proxy guards/headers, nonce CSP, private logs/referrers, body limits, maintenance, independent rate budgets, isolated CMS boundaries and authenticated write-only log ingestion passed.\n",
  );
} finally {
  if (process.env.TEST_KEEP_CADDY_FIXTURE === "1")
    process.stdout.write(`Retained Caddy fixture ${name} ${directory}\n`);
  else {
    if (upstreamCreated) podman("rm", "-f", upstream);
    if (created) podman("rm", "-f", name);
    rmSync(directory, { recursive: true, force: true });
  }
}

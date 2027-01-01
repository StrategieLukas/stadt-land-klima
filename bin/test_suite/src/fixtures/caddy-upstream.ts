/** Disposable Caddy integration upstream. Never included in application images. */
import { createServer } from "node:http";
const frontend = createServer((request, response) => {
  if (request.url?.startsWith("/_nuxt/fixture.") || request.url === "/api/fixture.js") {
    response.setHeader("Content-Type", request.url.endsWith(".css") ? "text/css" : "text/javascript");
    response.setHeader(
      "Cache-Control",
      request.url.startsWith("/_nuxt/") ? "public, max-age=31536000, immutable" : "no-store",
    );
    return response.end("/* public bundle */".repeat(256));
  }
  if (request.url === "/_test/cms-up") {
    cms.listen(9001, "0.0.0.0", () => response.end("started"));
    return;
  }
  if (request.url === "/_test/cms-down") {
    cms.close(() => response.end("stopped"));
    cms.closeAllConnections();
    return;
  }
  if (request.url === "/_test/maintenance-down") {
    maintenance.close(() => response.end("stopped"));
    maintenance.closeAllConnections();
    return;
  }
  if (request.url === "/_test/maintenance-up") {
    maintenance.listen(9090, "0.0.0.0", () => response.end("started"));
    return;
  }
  if (request.url === "/api/disconnected" || request.url?.startsWith("/_nuxt/disconnected")) {
    request.socket.destroy();
    return;
  }
  if (request.url?.startsWith("/api/stadtlandzahl/unavailable/")) {
    response.writeHead(Number(request.url.split("/").at(-1)), {
      "Content-Type": "application/json",
      "X-Request-ID": "21cd9239-4051-49ad-9c89-87aa88642930",
      "X-Debug": "private-host",
      "Set-Cookie": "token=private",
    });
    response.end(JSON.stringify({ reason: "verified_distribution_missing" }));
    return;
  }
  response.setHeader("X-Powered-By", "synthetic-upstream");
  response.setHeader("Content-Security-Policy", "script-src 'nonce-syntheticNonce'; object-src 'none'");
  if (request.url?.includes("unavailable") || request.url === "/logo.svg" || request.url === "/sitemap.xml")
    response.statusCode = 503;
  response.end("frontend");
});
const cms = createServer((request, response) => {
  request.resume();
  request.on("end", () => {
    if (request.url?.includes("unavailable")) response.statusCode = 503;
    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify({
        path: request.url,
        authorization: request.headers.authorization,
        cookie: request.headers.cookie,
        method: request.method,
        logStreamFields: request.headers["vl-stream-fields"],
        logIgnoreFields: request.headers["vl-ignore-fields"],
        accountId: request.headers.accountid,
        projectId: request.headers.projectid,
        realIp: request.headers["x-real-ip"],
        forwardedFor: request.headers["x-forwarded-for"],
        forwardedProto: request.headers["x-forwarded-proto"],
        forwarded: request.headers.forwarded,
      }),
    );
  });
});
const maintenance = createServer((request, response) => {
  response.setHeader("Content-Type", request.url === "/logo.svg" ? "image/svg+xml" : "text/html; charset=utf-8");
  response.end(
    JSON.stringify({
      maintenance: true,
      method: request.method,
      authorization: request.headers.authorization,
      cookie: request.headers.cookie,
    }),
  );
});
frontend.listen(9000, "0.0.0.0");
cms.listen(9001, "0.0.0.0");
maintenance.listen(9090, "0.0.0.0");

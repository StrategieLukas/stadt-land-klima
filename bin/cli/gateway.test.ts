import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gatewayEntrypoint, gatewayTargets } from "./gateway.ts";
import { root } from "./process.ts";

test("gateway preparation retains each environment's rules and can preserve a shared-host import", () => {
  for (const target of gatewayTargets) {
    const template = readFileSync(join(root, `caddy/Caddyfile.${target}`), "utf8");
    assert.equal(gatewayEntrypoint(template, []), template);
    assert.equal(
      gatewayEntrypoint(template, ["campaignmanager.caddy", "campaignmanager.caddy"]),
      `${template}import /etc/caddy/campaignmanager.caddy\n`,
    );
  }
});

test("gateway preparation rejects path expressions and repeats of managed companion files", () => {
  for (const file of ["../shared.caddy", "*.caddy", "extra.caddy\nimport other.caddy", "geoip.caddy"])
    assert.throws(() => gatewayEntrypoint("", [file]), /Preserved imports/);
});

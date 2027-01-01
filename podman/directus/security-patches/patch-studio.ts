import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

// Directus 11.17.4 always prepends its own OSM source to settings.basemaps.
// https://operations.osmfoundation.org/policies/tiles/ requires the canonical
// URL, visible attribution, normal browser caching and a valid site referrer.
const directus = createRequire("/directus/package.json");
const api = createRequire(directus.resolve("@directus/api/package.json"));
const file = join(dirname(api.resolve("@directus/app/package.json")), "dist/assets/v-form-DeyhrAq5.js");
let source = readFileSync(file, "utf8");
if (
  createHash("sha256").update(source).digest("hex") !==
  "e36ad8363efb260bc8129488e0c88836d27d5770989243d24b6655cfebede467"
) {
  throw new Error("Unreviewed Directus Studio map bundle");
}
const edits = [
  ["https://{a-c}.tile.openstreetmap.org/", "https://tile.openstreetmap.org/"],
  [
    "© OpenStreetMap contributors",
    '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
  ],
  // Studio normally removes attribution when a field becomes read-only.
  // Keep the copyright link expanded and add the control exactly once.
  ["attribution:new fY.AttributionControl,", "attribution:new fY.AttributionControl({compact:!1}),"],
  ["y=new fY.AttributionControl,", "y=new fY.AttributionControl({compact:!1}),"],
  [
    "c.addControl(N.attribution,`bottom-left`)",
    "c.hasControl(N.attribution)||c.addControl(N.attribution,`bottom-left`)",
  ],
  [
    "c.hasControl(N.attribution)&&c.removeControl(N.attribution)",
    "c.hasControl(N.attribution)||c.addControl(N.attribution,`bottom-left`)",
  ],
  // Restrict the exception to the public tile origin. Keep the CMS document's
  // default policy for every other request, including third-party links.
  [
    "referrer:Me(),signal:i.signal",
    'referrer:Me(),...(e.url.startsWith("https://tile.openstreetmap.org/")?{referrerPolicy:"strict-origin",credentials:"omit"}:{}),signal:i.signal',
  ],
] as const;
for (const [before, after] of edits) {
  if (source.split(before).length !== 2) throw new Error("Unexpected Directus Studio map source");
  source = source.replace(before, after);
}
// Studio assets are immutable for a year. Give the patched module and all
// three importers the same revision in both imports and module preloads.
// Otherwise a cached entry point keeps using the old tile host after rollout.
const revision = createHash("sha256").update(source).digest("hex").slice(0, 16);
const modules = [
  "v-form-DeyhrAq5.js",
  "index.It9epdPJ.entry.js",
  "private-D3-BW8m_.js",
  "input-rich-text-html-CNCNk8nF.js",
];
for (const name of [...modules, "../index.html"]) {
  const path = join(dirname(file), name);
  const original = path === file ? source : readFileSync(path, "utf8");
  const updated = modules.reduce((text, asset) => text.replaceAll(asset, asset + "?slk=" + revision), original);
  if (updated === original) throw new Error("Unreviewed Studio map import: " + name);
  writeFileSync(path, updated);
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { parse } from "yaml";
import { nameRoleReferences, resolveRoleReferences, ROLE_REFERENCE } from "./shared/roleReferences.ts";

const roles = new Map([
  ["ErfolgsprojekteRedaktion", "00000000-0000-4000-8000-0000000000aa"],
  ["LokalteamMitglied", "00000000-0000-4000-8000-0000000000bb"],
]);
const field = (rule: unknown) => ({
  collection: "directus_users",
  field: "localteams",
  meta: { note: "ErfolgsprojekteRedaktion", conditions: [{ name: "OnlyWhenLocalteam", required: true, rule }] },
});

test("field conditions resolve role names to this database's IDs and export them back to names", () => {
  const yaml = field({ _and: [{ role: { _in: ["$ROLE:ErfolgsprojekteRedaktion", "$ROLE:LokalteamMitglied"] } }] });
  const { fields, unresolved } = resolveRoleReferences([yaml, { field: "plain", meta: { conditions: null } }], roles);
  assert.deepEqual(unresolved, []);
  assert.deepEqual(fields[0], field({ _and: [{ role: { _in: [...roles.values()] } }] }));
  assert.deepEqual(fields[1], { field: "plain", meta: { conditions: null } });
  // Only conditions are mapped: other metadata that happens to match a name or ID stays as is.
  assert.deepEqual(nameRoleReferences(fields, roles), [yaml, { field: "plain", meta: { conditions: null } }]);
});

test("unknown role names stay unresolved and are reported for the strict second pass", () => {
  const { fields, unresolved } = resolveRoleReferences(
    [field({ role: { _in: ["$ROLE:ErfolgsprojekteRedaktion", "$ROLE:Missing"] } })],
    roles,
  );
  assert.deepEqual(unresolved, ["Missing"]);
  assert.deepEqual(fields[0], field({ role: { _in: [roles.get("ErfolgsprojekteRedaktion"), "$ROLE:Missing"] } }));
});

test("checked-in field conditions name roles that exist instead of database-specific UUIDs", () => {
  const root = new URL("../../schema/fields/", import.meta.url);
  const roleNames = new Set(
    readdirSync(new URL("../../roles/", import.meta.url))
      .filter((file) => file.endsWith(".yaml"))
      .map((file) => parse(readFileSync(new URL(`../../roles/${file}`, import.meta.url), "utf8")).name),
  );
  for (const collection of readdirSync(root)) {
    for (const file of readdirSync(new URL(`${collection}/`, root))) {
      const conditions = parse(readFileSync(new URL(`${collection}/${file}`, root), "utf8"))?.meta?.conditions;
      if (!conditions) continue;
      const text = JSON.stringify(conditions);
      assert.doesNotMatch(text, /"role":\{[^}]*[0-9a-f]{8}-[0-9a-f]{4}-/, `${collection}/${file}`);
      for (const [, name] of text.matchAll(/"\$ROLE:([^"]+)"/g))
        assert.ok(roleNames.has(name), `${collection}/${file} names unknown role ${name}`);
    }
  }
  assert.equal(ROLE_REFERENCE, "$ROLE:");
});

import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  consentReadiness,
  checkEnvironment,
  databaseRoleFailures,
  isAllowedSensitiveAccessor,
  isAllowedSensitivePermission,
} from "../security/startupChecks.js";

test("enabled startup checks reject missing/example signing and database secrets without disclosing values", () => {
  for (const env of [{}, { KEY: "some-random-key", SECRET: "secret", DB_PASSWORD: "password" }]) {
    const failures: string[] = [];
    const missing = checkEnvironment(env, failures);
    assert.ok(failures.length >= 2);
    if (!Object.keys(env).length) assert.equal(missing.size, 2);
  }
  const failures: string[] = [];
  checkEnvironment({ KEY: "a".repeat(64), SECRET: "b".repeat(64), DB_PASSWORD: "a-private-password" }, failures);
  assert.deepEqual(failures, []);
});

test("startup permission review accepts the private server identity but denies preview/public sensitive access", () => {
  for (const action of ["read", "create", "update", "delete"])
    assert.ok(isAllowedSensitiveAccessor("answers", action, "Frontend-Server"));
  assert.ok(isAllowedSensitiveAccessor("candidate", "read", "Frontend-Server"));
  for (const accessor of ["Frontend-Preview", "Frontend-Public", "Public", "User:unknown"])
    assert.equal(isAllowedSensitiveAccessor("candidate", "read", accessor), false);
  assert.equal(isAllowedSensitiveAccessor("directus_sessions", "read", "Frontend-Server"), false);
});

test("production database check rejects every elevated application role privilege", () => {
  const role = {
    rolsuper: false,
    rolcreaterole: false,
    rolcreatedb: false,
    rolreplication: false,
    rolbypassrls: false,
  };
  assert.deepEqual(databaseRoleFailures(role), []);
  for (const flag of Object.keys(role))
    assert.deepEqual(databaseRoleFailures({ ...role, [flag]: true }), [
      `Database application role has forbidden privilege: ${flag}`,
    ]);
});

test("legacy KEY is a retained identifier rather than a required signing credential", () => {
  for (const KEY of [undefined, "legacy-instance", "some-random-key"]) {
    const failures: string[] = [];
    checkEnvironment({ KEY, SECRET: "b".repeat(64), DB_PASSWORD: "a-private-password" }, failures);
    assert.deepEqual(failures, []);
  }
  const failures: string[] = [];
  checkEnvironment({ SECRET: "short", DB_PASSWORD: "a-private-password" }, failures);
  assert.ok(failures.some((failure) => failure.includes("SECRET")));
});

test("database role review rejects privileged membership even when direct attributes are unprivileged", () => {
  const role = {
    rolsuper: false,
    rolcreaterole: false,
    rolcreatedb: false,
    rolreplication: false,
    rolbypassrls: false,
  };
  assert.deepEqual(databaseRoleFailures({ ...role, privileged_memberships: [] }), []);
  for (const name of ["pg_read_server_files", "pg_execute_server_program", "privileged-parent"]) {
    assert.deepEqual(databaseRoleFailures({ ...role, privileged_memberships: [name] }), [
      `Database application role belongs to privileged role: ${name}`,
    ]);
  }
});

test("startup checks reject the documented replace-with credential placeholders without printing their values", () => {
  const env = {
    SECRET: "replace-with-a-production-signing-secret",
    DB_PASSWORD: "replace-with-secure-db-password",
    CLI_DIRECTUS_STATIC_TOKEN: "replace-with-admin-token",
  };
  const failures: string[] = [];
  checkEnvironment(env, failures);
  for (const name of Object.keys(env)) assert.ok(failures.some((failure) => failure.startsWith(name + " ")));
  for (const value of Object.values(env)) assert.ok(!failures.join("\n").includes(value));
});

test("imported reviewer policy passes startup only for the restricted MFA case permissions", () => {
  const read = (file: string) => parse(readFileSync(new URL("../../" + file + ".yaml", import.meta.url), "utf8"));
  const role = read("roles/Compliance-Reviewer");
  const policy = read("policies/Compliance-Reviewer");
  assert.deepEqual(role.policies, [policy.name]);
  const actions: string[] = [];
  for (const grant of policy.permissions) {
    if (grant.collection !== "feedback") continue;
    const row = {
      ...grant,
      accessor_name: role.name,
      policy_name: policy.name,
      enforce_tfa: policy.enforce_tfa,
      admin_access: policy.admin_access,
      fields: grant.fields.join(","),
    };
    actions.push(row.action);
    assert.ok(isAllowedSensitivePermission(row));
    for (const change of [
      { accessor_name: "Planungsteam" },
      { policy_name: "Feedback-Manager" },
      { accessor_name: "User:unknown" },
      { enforce_tfa: false },
      { admin_access: true },
      { permissions: null },
      { permissions: { type: { _in: ["bug", "privacy_request"] } } },
      { action: "create" },
      { action: "delete" },
      { fields: null },
      { fields: "status,content" },
    ])
      assert.equal(isAllowedSensitivePermission({ ...row, ...change }), false, JSON.stringify(change));
    if (row.action === "update") assert.equal(isAllowedSensitivePermission({ ...row, fields: "*" }), false);
  }
  assert.deepEqual(actions, ["read", "update"]);
});

test("consent readiness requires all components and one populated version per agreement", async () => {
  const components = ["hook-consent-check", "module-consent", "endpoint-consent"].map((folder) => ({ folder }));
  const terms = { type: "terms_of_service", populated: true };
  const privacy = { type: "data_protection", populated: true };
  const check = (enabled: typeof components, versions: (typeof terms)[]) =>
    consentReadiness({
      query: async (sql: string) => ({ rows: sql.includes("directus_extensions") ? enabled : versions }),
    } as unknown as Parameters<typeof consentReadiness>[0]);
  assert.deepEqual(await check(components, [terms, privacy]), []);
  assert.equal((await check([], [])).length, 5);
  assert.equal((await check(components, [terms, terms, { ...privacy, populated: false }])).length, 2);
});

test("only reviewed personal local-team rules on editorial profiles pass the sensitive-access guard", () => {
  for (const name of ["Lokalteam-Mitglied", "Lokalteam-Einladung-Mitglieder"]) {
    const policy = parse(readFileSync(new URL("../../policies/" + name + ".yaml", import.meta.url), "utf8"));
    for (const grant of policy.permissions) {
      if (!["directus_users", "editors", "localteams"].includes(grant.collection)) continue;
      const row = {
        ...grant,
        accessor_name: "User:fixture",
        personal_role: "ErfolgsprojekteRedaktion",
        policy_name: policy.name,
        admin_access: false,
        app_access: false,
        enforce_tfa: false,
        ip_access: null,
        fields: grant.fields.join(","),
      };
      assert.ok(isAllowedSensitivePermission(row), name + " " + row.collection + " " + row.action);
      for (const change of [
        { personal_role: null },
        { personal_role: "Frontend-Server" },
        { personal_role: "WahlcheckAdmin" },
        { personal_role: "Compliance-Reviewer" },
        { accessor_name: "Public" },
        { policy_name: "Read-Everything" },
        { admin_access: true },
        { app_access: true },
        { enforce_tfa: true },
        { ip_access: "10.0.0.1" },
        { permissions: null },
        { fields: "*" },
        { fields: row.fields + ",token" },
        { presets: { status: "active" } },
        { validation: { unreviewed: true } },
        { action: "delete" },
        { collection: "directus_roles" },
      ])
        assert.equal(isAllowedSensitivePermission({ ...row, ...change }), false, JSON.stringify(change));
    }
  }
});

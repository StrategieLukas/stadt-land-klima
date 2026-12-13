import assert from "node:assert/strict";
import { test } from "node:test";
import { imageRetentionPlan, imageRetentionLocks, stagedVolumesToRemove } from "./image-retention.ts";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";

test("image retention distinguishes build-cache rows from active, successful previous and explicit recovery images", () => {
  const image = (n: number, Names: string[], Containers = 0) => ({
    Id: n.toString(16).padStart(64, "0"),
    Names,
    Created: n,
    Containers,
  });
  const rows = [
    image(1, ["localhost/slk-podman-frontend:release-11111111"], 1),
    image(2, ["localhost/slk-podman-directus:release-22222222"]),
    image(2, ["localhost/slk-podman-directus:release-222222223333"]),
    image(3, ["localhost/slk-podman-directus:release-33333333"]), // More recent failed build.
    image(4, []), // Build cache.
    image(5, ["docker.io/postgis/postgis:17"]),
    image(6, ["localhost/slk-podman-directus:rollback-20261028"]),
    image(7, [], 1), // An untagged image used by a container also survives.
  ];
  const plan = imageRetentionPlan(rows, ["release-11111111", "release-22222222"]);
  assert.equal(plan.imageCount, 7);
  assert.deepEqual(
    plan.preserve.map((i) => Number.parseInt(i.Id, 16)),
    [1, 2, 5, 6, 7],
  );
  assert.equal(plan.preserve[1]!.Names.length, 2);
  assert.throws(() => imageRetentionPlan(rows, []));
  assert.throws(() => imageRetentionPlan([{ ...rows[0]!, Id: "--all" }], ["release-11111111"]));
});

test("staging retention protects the active tag and an explicit prebuilt release without activation records", () => {
  const sha = "a".repeat(40);
  const image = (n: number, Names: string[]) => ({ Id: n.toString(16).padStart(64, "0"), Names, Created: n });
  const rows = [
    image(1, ["localhost/slk-podman-directus:release-a9b4af16"]),
    image(2, ["localhost/slk-podman-directus:release-d038f2ba3eaa"]), // Never activated.
    image(3, [`localhost/slk-podman-frontend:prebuilt-${sha}`]),
    image(4, [`localhost/slk-podman-frontend:prebuilt-${"b".repeat(40)}`]), // Abandoned transfer.
    image(5, ["localhost/slk-podman-directus-runtime:local"]),
  ];
  const plan = imageRetentionPlan(rows, ["release-a9b4af16", `prebuilt-${sha}`]);
  assert.deepEqual(
    plan.preserve.map((i) => Number.parseInt(i.Id, 16)),
    [1, 3, 5],
  );
  assert.throws(() => imageRetentionPlan(rows, ["prebuilt-1234"]), /release records/);
  assert.throws(() => imageRetentionPlan(rows, ["latest"]), /release records/);
});

test("staged output cleanup removes only abandoned release attempts of the selected project", () => {
  const sha = "c".repeat(40);
  const volumes = [
    "slk-podman-staging_frontend-output",
    "slk-podman-staging_frontend-output_before_d038f2ba3eaa",
    "slk-podman-staging_frontend-output_a9b4af16",
    "slk-podman-staging_frontend-output_3753b711caea",
    "slk-podman-staging_frontend-output_d038f2ba3eaa1",
    `slk-podman-staging_frontend-output_prebuilt-${sha.slice(0, 12)}`,
    `slk-podman-staging_frontend-output_prebuilt-${"d".repeat(12)}`,
    "slk-podman-staging_uploads",
    "other_frontend-output_3753b711caea",
  ];
  assert.deepEqual(stagedVolumesToRemove(volumes, "slk-podman-staging", ["release-a9b4af16", `prebuilt-${sha}`]), [
    "slk-podman-staging_frontend-output_3753b711caea",
    "slk-podman-staging_frontend-output_d038f2ba3eaa1",
    `slk-podman-staging_frontend-output_prebuilt-${"d".repeat(12)}`,
  ]);
  assert.throws(() => stagedVolumesToRemove(volumes, "../x", []), /project/);
});

test(
  "image cleanup cannot prune staged images between automatic release phases",
  { skip: process.platform !== "linux" },
  async (t) => {
    const runtime = mkdtempSync(join(tmpdir(), "slk-image-lock-"));
    t.after(() => rmSync(runtime, { recursive: true, force: true }));
    const holder = spawn(
      "flock",
      [
        "--close",
        join(runtime, "fixture.update.lock"),
        process.execPath,
        "-e",
        "console.log('locked');process.stdin.resume()",
      ],
      { stdio: ["pipe", "pipe", "inherit"] },
    );
    const exited = once(holder, "close");
    try {
      await once(holder.stdout, "data");
      const probe = spawnSync(
        "flock",
        imageRetentionLocks(runtime, "fixture", process.execPath, ["-e", "process.stdout.write('pruned')"]),
        { encoding: "utf8" },
      );
      assert.equal(probe.status, 75);
      assert.equal(probe.stdout, "");
    } finally {
      holder.stdin.end();
      await exited;
    }
  },
);

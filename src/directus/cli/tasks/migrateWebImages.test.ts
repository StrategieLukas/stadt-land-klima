import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { migrateWebImages } from "../migrateWebImages.ts";

test("web image migration repairs metadata and creates bounded sources without changing links", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "slk-images-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const add = async (data: Buffer) => {
    const id = randomUUID();
    const filename_disk = id + ".png";
    await writeFile(join(root, filename_disk), data);
    return { id, filename_disk, type: "image/png", storage: "local", width: null, height: null, filesize: 0 };
  };
  const smallData = await sharp(randomBytes(750 * 500 * 3), { raw: { width: 750, height: 500, channels: 3 } })
    .png()
    .toBuffer();
  const wideData = await sharp({ create: { width: 6600, height: 250, channels: 4, background: "blue" } })
    .png()
    .toBuffer();
  const largeData = await sharp(randomBytes(2700 * 660 * 3), { raw: { width: 2700, height: 660, channels: 3 } })
    .png()
    .toBuffer();
  assert.ok(largeData.length > 5_000_000);
  const small = await add(smallData);
  const wide = await add(wideData);
  const large = await add(largeData);
  const files = [small, wide, large];
  const cached = join(root, large.id + "__" + "a".repeat(40) + ".webp");
  await writeFile(cached, "obsolete");
  const original = () => readFile(join(root, large.filename_disk));
  let fail = false;
  const db = {
    async query(sql: string, params: unknown[] = []) {
      if (sql.startsWith("SELECT id,storage")) return { rows: files.filter((file) => file.id === params[0]) };
      if (sql.startsWith("SELECT")) return { rows: files };
      if (sql.includes("UPDATE directus_files")) {
        if (fail && params[0] === large.id) throw new Error("synthetic write failure");
        const [id, width, height, filesize] = params;
        Object.assign(
          files.find((file) => file.id === id)!,
          { width, height, filesize },
        );
      }
      return { rows: [] };
    },
  } as unknown as Parameters<typeof migrateWebImages>[0];
  const before = await readdir(root);
  assert.deepEqual(await migrateWebImages(db, root), {
    unchanged: 0,
    dimensions: 1,
    replace: 1,
    sidecar: 1,
    failed: 0,
  });
  assert.deepEqual(await readdir(root), before);
  assert.equal(small.width, null);
  assert.deepEqual(await original(), largeData);
  fail = true;
  assert.equal((await migrateWebImages(db, root, true)).failed, 1);
  assert.deepEqual(await original(), largeData);
  assert.equal(await readFile(cached, "utf8"), "obsolete");
  fail = false;
  assert.equal((await migrateWebImages(db, root, true)).replace, 1);
  assert.equal(small.width, 750);
  assert.deepEqual(await readFile(join(root, small.filename_disk)), smallData);
  assert.deepEqual(await readFile(join(root, wide.filename_disk)), wideData);
  assert.equal((await sharp(join(root, wide.id + "__slk_web")).metadata()).width, 2560);
  assert.ok((await original()).length <= 5_000_000);
  assert.ok((await sharp(await original()).metadata()).width <= 2560);
  assert.equal((await readdir(root)).length, 4);
  assert.equal((await migrateWebImages(db, root, true)).unchanged, 3);
  files.push({ ...small, id: randomUUID(), filename_disk: wide.id + "__slk_web" });
  assert.equal((await migrateWebImages(db, root)).failed, 1);
  files.pop();
  files.push(await add(Buffer.from("malformed")));
  assert.equal((await migrateWebImages(db, root)).failed, 1);
});

import { randomUUID } from "node:crypto";
import { link, lstat, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { basename, join, parse, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import sharp from "sharp";

// Match the pinned Directus raster upload policy and local web-source naming.
const formats = new Map([
  ["image/jpeg", "jpeg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
] as const);
const byteLimit = 5_000_000;
const webEdge = 2560;
const options = { animated: true, limitInputPixels: 40_000_000, failOn: "error" } as const;
type Image = {
  id: string;
  storage: string;
  filename_disk: string;
  type: "image/png" | "image/jpeg" | "image/webp";
  width: number | null;
  height: number | null;
  filesize: number | string | null;
};

async function statFile(path: string) {
  const stat = await lstat(path);
  if (!stat.isFile() || !stat.size) throw new Error("invalid_file");
  return stat;
}

export async function planWebImage(file: Image, root: string, dimensionLimit: number) {
  const name = file.filename_disk;
  if (file.storage !== "local" || !name || basename(name) !== name || !/^[a-f0-9-]{36}$/i.test(file.id))
    throw new Error("unsupported_storage");
  const source = join(root, name);
  const stat = await statFile(source);
  const image = sharp(source, options);
  const metadata = await image.metadata();
  const format = formats.get(file.type);
  if (!format || metadata.format !== format || (metadata.pages ?? 1) > 100) throw new Error("invalid_image");
  const width = metadata.width;
  const height = metadata.pageHeight ?? metadata.height;
  const replace = stat.size > byteLimit;
  const sidecar = !replace && Math.max(width, height) > dimensionLimit;
  const repair = width !== file.width || height !== file.height || stat.size !== Number(file.filesize);
  if (!replace && !sidecar) {
    // Exercise decoding as well as the header, even when the row looks correct.
    await image.resize({ width: 1, height: 1, fit: "inside" }).toBuffer();
    return repair ? { width, height, size: stat.size, target: null, data: null, kind: "dimensions" as const } : null;
  }
  if ((metadata.pages ?? 1) === 1) image.autoOrient();
  const render = (edge: number) =>
    image
      .clone()
      .resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true })
      .toFormat(format)
      .toBuffer({ resolveWithObject: true });
  let result = await render(webEdge);
  if (result.data.length > byteLimit) {
    const { width: w, height: h, pageHeight } = result.info;
    result = await render(Math.max(1, Math.floor(Math.max(w, pageHeight ?? h) * Math.sqrt(1_000_000 / (w * h)))));
  }
  const output = await sharp(result.data, options).metadata();
  if (
    result.data.length > byteLimit ||
    output.format !== format ||
    Math.max(output.width, output.pageHeight ?? output.height) > webEdge ||
    (output.pages ?? 1) !== (metadata.pages ?? 1)
  )
    throw new Error("invalid_output");
  if (replace)
    return {
      width: output.width,
      height: output.pageHeight ?? output.height,
      size: result.data.length,
      target: source,
      data: result.data,
      kind: "replace" as const,
    };
  const target = join(root, file.id + "__slk_web");
  const existing = await statFile(target).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== "ENOENT") throw err;
    return null;
  });
  const matches = existing?.size === result.data.length && result.data.equals(await readFile(target));
  if (matches && !repair) return null;
  return {
    width,
    height,
    size: stat.size,
    target: matches ? null : target,
    data: matches ? null : result.data,
    kind: "sidecar" as const,
  };
}

type Database = Pick<pg.Client, "query">;
type Plan = NonNullable<Awaited<ReturnType<typeof planWebImage>>>;

// Run with uploads quiesced. Each original is replaced by a same-directory
// rename. Keep the prior inode until its metadata has committed.
async function applyWebImage(db: Database, file: Image, plan: Plan, root: string, derivatives: Map<string, string[]>) {
  const temporary = join(root, ".slk-" + randomUUID());
  const previous = temporary + ".previous";
  let backedUp = false;
  let installed = false;
  let committing = false;
  let staged = false;
  try {
    if (plan.target && plan.data) {
      await writeFile(temporary, plan.data, { flag: "wx", mode: 0o600, flush: true });
      staged = true;
      try {
        await link(plan.target, previous);
        backedUp = true;
      } catch (error) {
        if (plan.kind === "replace" || (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      await rename(temporary, plan.target);
      installed = true;
    }
    await db.query(
      `UPDATE directus_files SET width=$2, height=$3, filesize=$4,
         metadata=CASE WHEN $5 THEN NULL ELSE metadata END,
         modified_on=CASE WHEN $5 THEN CURRENT_TIMESTAMP ELSE modified_on END
       WHERE id=$1`,
      [file.id, plan.width, plan.height, plan.size, plan.kind === "replace"],
    );
    // Only the pinned Directus transformer's cached derivatives, never a stored original.
    for (const name of derivatives.get(parse(file.filename_disk).name) ?? []) {
      await unlink(join(root, name));
    }
    committing = true;
    await db.query("COMMIT");
  } catch (error) {
    if (!committing && installed && plan.target) {
      if (backedUp) await rename(previous, plan.target);
      else await unlink(plan.target);
    }
    if (!installed && backedUp) await unlink(previous);
    if (!installed && staged) await unlink(temporary);
    throw error;
  }
  if (backedUp) await unlink(previous);
}

export async function migrateWebImages(db: Database, root: string, apply = false, dimensionLimit = 6000) {
  if (!Number.isSafeInteger(dimensionLimit) || dimensionLimit < webEdge) throw new Error("Invalid CMS dimension limit");
  const totals = { unchanged: 0, dimensions: 0, sidecar: 0, replace: 0, failed: 0 };
  const rows = (
    await db.query<{ id: string }>(`SELECT id FROM directus_files WHERE type = ANY($1) ORDER BY id`, [
      [...formats.keys()],
    ])
  ).rows;
  const derivatives = new Map<string, string[]>();
  const originals = new Set<string>();
  const sharedPaths = new Set<string>();
  for (const { filename_disk } of (
    await db.query<{ filename_disk: string }>("SELECT filename_disk FROM directus_files WHERE storage='local'")
  ).rows) {
    if (originals.has(filename_disk)) sharedPaths.add(filename_disk);
    originals.add(filename_disk);
  }
  if (apply) {
    for (const name of await readdir(root)) {
      const match = /^(.+)__[a-f0-9]{40}\.[a-z0-9]+$/i.exec(name);
      if (!match || originals.has(name)) continue;
      const group = derivatives.get(match[1]) ?? [];
      group.push(name);
      derivatives.set(match[1], group);
    }
  }
  for (const { id } of rows) {
    try {
      if (apply) await db.query("BEGIN");
      const {
        rows: [file],
      } = await db.query<Image>(
        "SELECT id,storage,filename_disk,type,width,height,filesize FROM directus_files WHERE id=$1" +
          (apply ? " FOR UPDATE NOWAIT" : ""),
        [id],
      );
      if (!file) throw new Error("missing_record");
      // Never replace a file used by a second record, including legacy imports.
      if (sharedPaths.has(file.filename_disk) || originals.has(file.id + "__slk_web")) throw new Error("shared_path");
      const plan = await planWebImage(file, root, dimensionLimit);
      if (apply) {
        if (plan) await applyWebImage(db, file, plan, root, derivatives);
        else await db.query("COMMIT");
      }
      totals[plan?.kind ?? "unchanged"]++;
      if (plan) console.info(id, plan.kind);
    } catch (error) {
      if (apply) await db.query("ROLLBACK");
      totals.failed++;
      const code =
        error instanceof Error &&
        /^(invalid_file|unsupported_storage|invalid_image|invalid_output|missing_record|shared_path)$/.test(
          error.message,
        )
          ? error.message
          : "processing_failed";
      console.error(id, code);
    }
  }
  return totals;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && !["--apply", "--dry-run"].includes(args[0])))
    throw new Error("Use --dry-run or --apply");
  const apply = args[0] === "--apply";
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_DATABASE,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    connectionTimeoutMillis: 10_000,
  });
  await db.connect();
  try {
    const counts = await migrateWebImages(
      db,
      process.env.STORAGE_LOCAL_ROOT || "/directus/uploads",
      apply,
      Number(process.env.ASSETS_TRANSFORM_IMAGE_MAX_DIMENSION || 6000),
    );
    console.info(apply ? "Applied" : "Dry run", counts);
    if (counts.failed) process.exitCode = 1;
  } finally {
    await db.end();
  }
}

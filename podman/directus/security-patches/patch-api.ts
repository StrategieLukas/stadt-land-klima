/** Narrow, source-verified hardening of the pinned 11.17.4 image. No version upgrade. */
import { loggingPatches } from "./logging-patches.ts";
import { authorizationPatches } from "./authorization-patches.ts";
import { mailPatches } from "./mail-patches.ts";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const deepGuard = `
  // SLK pinned-runtime guard: reject inherited path segments before any setter.
  let slkNodes = 0;
  function slkCheck(value, depth = 0, relationPath = true) {
    if (++slkNodes > 10000 || depth > 20) throw new InvalidQueryError({reason: 'Deep query exceeds safety limits'});
    if (Array.isArray(value)) { for (const child of value) slkCheck(child, depth + 1, relationPath); return; }
    if (value && typeof value === 'object') for (const [name, child] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(name)) throw new InvalidQueryError({reason: 'Invalid deep path'});
      const parameter = name.startsWith('_');
      if (relationPath && !parameter && name.split(/[.[\\]]/).some(segment => segment === 'prototype' || segment in Object.prototype || segment in Array.prototype || (segment !== 'name' && segment in Function.prototype))) throw new InvalidQueryError({reason: 'Invalid deep path'});
      slkCheck(child, depth + 1, relationPath && (!parameter || name === '_deep'));
    }
  }
  slkCheck(deep);
`;
export const geometryGuard = `
    // SLK pinned-runtime guard: a geometry subtype is an identifier, never SQL.
    if (!/^geometry(?:\\.(?:point|linestring|polygon|multipoint|multilinestring|multipolygon|geometrycollection))?$/i.test(field.type)) throw new Error('Invalid geometry subtype');
`;
export const assetGuard = `
    // SLK pinned-runtime guard: cap output dimensions, including raw transforms.
    for (const [slkMethod, ...slkArgs] of transforms) {
      if (slkMethod === 'resize') {
        const slkOptions = slkArgs[0] && typeof slkArgs[0] === 'object' ? slkArgs[0] : {width: slkArgs[0], height: slkArgs[1]};
        for (const slkDimension of [slkOptions.width, slkOptions.height]) {
          if (slkDimension != null && (!Number.isInteger(slkDimension) || slkDimension < 1 || slkDimension > 4096)) throw new IllegalAssetTransformationError({invalidTransformations: ['width', 'height']});
        }
      }
      // These advanced canvas operations are not used by the website or Studio presets.
      if (['extend', 'affine', 'composite', 'joinChannel'].includes(slkMethod)) throw new IllegalAssetTransformationError({invalidTransformations: [slkMethod]});
    }
`;

const rasterStorage = `
import { Readable as SLKReadable } from 'node:stream';
const slkRasterTypes = new Map([['image/jpeg','jpeg'],['image/png','png'],['image/webp','webp']]);
const slkWebBytes = 5_000_000;
const slkWebEdge = 2560;
// Follow Directus's UUID prefix so replacement and deletion also remove this file.
const slkWebName = (id) => id + '__slk_web';
`;

const rasterUploadGuard = `
import slkSharp from 'sharp';
let slkRasterUploads = 0;
async function slkCleanRaster(stream, format) {
  if (++slkRasterUploads > 4) {
    slkRasterUploads--;
    throw new ServiceUnavailableError({service:'files',reason:'Image processing is busy. Try again.'});
  }
  try {
    const maxBytes = 20 * 1024 * 1024;
    const parts = [];
    let length = 0;
    for await (const chunk of stream) {
      length += chunk.length;
      if (length > maxBytes) throw new ContentTooLargeError();
      parts.push(Buffer.from(chunk));
    }
    if (stream.truncated === true) throw new ContentTooLargeError();
    const input = Buffer.concat(parts, length);
    parts.length = 0;
    const raster = slkSharp(input, {limitInputPixels:40000000, animated:true, failOn:'error'});
    const metadata = await raster.metadata();
    if (metadata.format !== format || (metadata.pages ?? 1) > 100) throw new InvalidPayloadError({reason:'Invalid raster image format'});
    if ((metadata.pages ?? 1) === 1) raster.autoOrient();
    // Decide from the incoming bytes, before stripping metadata or recompressing.
    // Preserve the format and the file extension, including transparent PNGs.
    let full;
    if (length <= slkWebBytes) {
      full = await raster.clone().toFormat(format).toBuffer();
      if (full.length > maxBytes) throw new ContentTooLargeError();
      // Even small files can exceed the CMS transformer's source dimension
      // limit. Only these need a separate, bounded source for web variants.
      if (Math.max(metadata.width, metadata.pageHeight ?? metadata.height) <= env["ASSETS_TRANSFORM_IMAGE_MAX_DIMENSION"]) {
        return { stored: full };
      }
    }
    const reduce = (edge) => raster.clone()
      .resize({width:edge, height:edge, fit:'inside', withoutEnlargement:true})
      .toFormat(format).toBuffer({resolveWithObject:true});
    let output = await reduce(slkWebEdge);
    if (output.data.length > slkWebBytes) {
      // Dense lossless images can still be large. Retry once from the source
      // with room for one million RGBA pixels across all frames.
      const {width, height, pageHeight} = output.info;
      const edge = Math.max(width, pageHeight ?? height);
      output = await reduce(Math.max(1, Math.floor(edge * Math.sqrt(1_000_000 / (width * height)))));
    }
    if (output.data.length > slkWebBytes) throw new ContentTooLargeError();
    return full ? { stored: full, web: output.data } : { stored: output.data };
  } catch (error) {
    if (error instanceof ContentTooLargeError || error instanceof InvalidPayloadError) throw error;
    throw new InvalidPayloadError({reason:'Invalid or oversized raster image'});
  } finally {
    slkRasterUploads--;
  }
}
`;

// A resize needs source dimensions to generate its preset and derivative cache key.
// Other transforms can wait until the cache misses. Never modify the stored file.
export const assetDimensions = `
    let { width, height } = file;
    const slkInspectLocal = async (name, size, expected, sourceVersion) => {
      if (range || file.storage !== "local" || !Number.isSafeInteger(size) || size < 1) return;
      const load = sharp.counters();
      if (load.queue + load.process > env["ASSETS_TRANSFORM_MAX_CONCURRENT"]) return;
      const stream = await storage.location(file.storage).read(name, {
        version: sourceVersion, range: { start: 0, end: size - 1 }
      });
      const bytes = Buffer.alloc(size);
      let offset = 0;
      for await (const chunk of stream) {
        if (!Buffer.isBuffer(chunk) || offset + chunk.length > size) return;
        offset += chunk.copy(bytes, offset);
      }
      if (offset !== size || (expected === "png" && bytes.toString("hex", 0, 8) !== "89504e470d0a1a0a")) return;
      const metadata = await sharp(bytes, {
        limitInputPixels: Math.trunc(env["ASSETS_TRANSFORM_IMAGE_MAX_DIMENSION"] ** 2),
        failOn: env["ASSETS_INVALID_IMAGE_SENSITIVITY_LEVEL"]
      }).metadata();
      if (metadata.format === expected) return { bytes, metadata };
    };
    const slkReadPngDimensions = async () => {
      const size = Number(file.filesize);
      if (width == null && height == null && type === "image/png" && size >= 33 && size <= 1048576) {
        try {
          const result = await slkInspectLocal(file.filename_disk, size, "png", version);
          if (result && (result.metadata.pages ?? 1) === 1) {
            width = result.metadata.width;
            height = result.metadata.height;
          }
        } catch {
          // Keep the original refusal for unreadable or malformed sources.
        }
      }
    };
`;

// Called only on a cache miss, after permission and transform checks. Never
// let an oversized original reach the transformer, even if its web copy is lost.
const assetSource = `
    if (!slkResizePng && width == null && height == null) await slkReadPngDimensions();
    let slkWebStream;
    const slkFormat = slkRasterTypes.get(type);
    if (!range && file.storage === "local" && slkFormat && width && height &&
        Math.max(width, height) > env["ASSETS_TRANSFORM_IMAGE_MAX_DIMENSION"]) {
      try {
        const name = slkWebName(id);
        const size = Number((await storage.location(file.storage).stat(name)).size);
        if (size <= slkWebBytes) {
          const result = await slkInspectLocal(name, size, slkFormat);
          if (result && Math.max(result.metadata.width, result.metadata.height) <= slkWebEdge) {
            width = result.metadata.width;
            height = result.metadata.height;
            slkWebStream = SLKReadable.from([result.bytes]);
          }
        }
      } catch {
        // Missing or invalid web sources retain the normal dimension refusal.
      }
    }
`;
export const assetRejection = `
        logger.warn({
          event: "directus.asset.transform_rejected", severity: "warn",
          userId: this.accountability?.user ?? null, actorType: this.accountability?.user ? "user" : "anonymous",
          resource: !width || !height ? "missing_dimensions" : "oversized_source",
          resourceId: id
        }, "Image transform rejected");
`;
const assetPreset = `
    const slkResizePng = type === "image/png" && width == null && height == null &&
      (transformation?.transformationParams?.width || transformation?.transformationParams?.height);
    if (slkResizePng) {
      await slkReadPngDimensions();
      // Directus silently drops a resize when either source dimension is absent.
      if (!width || !height || Math.max(width, height) > env["ASSETS_TRANSFORM_IMAGE_MAX_DIMENSION"]) {
        ${assetRejection}
        throw new IllegalAssetTransformationError({ invalidTransformations: ["width", "height"] });
      }
    }
    const transforms = transformation ? resolvePreset(transformation, slkResizePng ? { ...file, width, height } : file) : [];
`;

const transformBranch = "if (type && transforms.length > 0 && SUPPORTED_IMAGE_TRANSFORM_FORMATS.includes(type))";
const assetDigest = "ed0bbcfcdc8fa3247a4e1d15665eb4d3989e41f231bc218a45713399df82478e";
export function patchDirectusApi(root: string) {
  const definitions = [
    [
      "dist/utils/sanitize-query.js",
      "422460fef55a286403407c1e6ce24b58cb0dcd9c995231de2233632161f21e1f",
      "\tawait parse(deep);",
      deepGuard + "\tawait parse(deep);",
    ],
    [
      "dist/database/helpers/geometry/dialects/postgres.js",
      "7141f87befe1a9c9de052126a6200180f0d84a7d238e42c0269497df7b606f0d",
      "\tcreateColumn(table, field) {",
      "\tcreateColumn(table, field) {" + geometryGuard,
    ],
    // Resolve presets after the storage version is available, before naming the derivative.
    [
      "dist/services/assets.js",
      assetDigest,
      "const transforms = transformation ? resolvePreset(transformation, file) : [];",
      "",
    ],
    [
      "dist/services/assets.js",
      assetDigest,
      transformBranch,
      assetDimensions + assetPreset + assetGuard + transformBranch,
    ],
    ["dist/services/assets.js", assetDigest, "const { width, height } = file;", assetSource],
    [
      "dist/services/assets.js",
      assetDigest,
      "//#region src/services/assets.ts",
      rasterStorage + "//#region src/services/assets.ts",
    ],
    [
      "dist/services/assets.js",
      assetDigest,
      "const readStream = await storage.location(file.storage).read(file.filename_disk, {",
      "const readStream = slkWebStream ?? await storage.location(file.storage).read(file.filename_disk, {",
    ],
    [
      "dist/services/assets.js",
      assetDigest,
      "logger.warn(`Image is too large to be transformed, or image size couldn't be determined.`);",
      assetRejection,
    ],
  ] as const;
  // Verify every original before changing any file. Unexpected vendor bytes fail the build.
  const allDefinitions = [
    ...definitions.map(([file, sha256, marker, replacement]) => ({
      file,
      sha256,
      replacements: [[marker, replacement]] as [string, string][],
    })),
    ...authorizationPatches,
    ...loggingPatches,
    ...mailPatches,
    {
      file: "dist/services/files.js",
      sha256: "9ab6b06dd1b72791cb81e8a243106647fe60fffa279ed306e26ad19547c68e4b",
      replacements: [
        ["//#region src/services/files.ts", rasterStorage + rasterUploadGuard + "//#region src/services/files.ts"],
        [
          "\t\tconst disk = storage.location(payload.storage);",
          "\t\tconst format = slkRasterTypes.get(payload.type);\n" +
            "\t\tconst raster = format && await slkCleanRaster(stream, format);\n" +
            "\t\tif (raster) {\n" +
            "\t\t\tstream = SLKReadable.from([raster.stored]);\n" +
            "\t\t\tdelete payload.metadata;\n" +
            "\t\t\tdelete payload.width;\n" +
            "\t\t\tdelete payload.height;\n" +
            "\t\t}\n" +
            "\t\tconst disk = storage.location(payload.storage);",
        ],
        [
          "const { size } = await storage.location(payload.storage).stat(payload.filename_disk);",
          `if (raster?.web) {
            await disk.write(slkWebName(primaryKey), SLKReadable.from([raster.web]), payload.type);
          }
          const { size } = await storage.location(payload.storage).stat(payload.filename_disk);`,
        ],
      ] as [string, string][],
    },
  ];
  // Several independent guards can protect the same pinned file. Compose their
  // replacements before writing, so one guard can never overwrite another.
  const grouped = new Map<string, { file: string; sha256: string; replacements: [string, string][] }>();
  for (const definition of allDefinitions) {
    const existing = grouped.get(definition.file);
    if (existing) {
      if (existing.sha256 !== definition.sha256) throw new Error(`Conflicting Directus source: ${definition.file}`);
      existing.replacements.push(...definition.replacements);
    } else grouped.set(definition.file, { ...definition, replacements: [...definition.replacements] });
  }
  const checked = Array.from(grouped.values()).map(({ file, sha256: digest, replacements }) => {
    const path = join(root, file),
      source = readFileSync(path, "utf8");
    if (
      createHash("sha256").update(source).digest("hex") !== digest ||
      replacements.some(([marker]) => source.split(marker).length !== 2)
    )
      throw new Error(`Unreviewed Directus source: ${file}`);
    return {
      path,
      source: replacements.reduce((result, [marker, replacement]) => result.replace(marker, replacement), source),
    };
  });
  for (const { path, source } of checked) writeFileSync(path, source);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const require = createRequire("/directus/package.json");
  const version: unknown = JSON.parse(readFileSync("/directus/package.json", "utf8"));
  if (!version || typeof version !== "object" || !("version" in version) || version.version !== "11.17.4")
    throw new Error("Expected Directus 11.17.4");
  patchDirectusApi(dirname(require.resolve("@directus/api/package.json")));
  console.info(
    "Applied verified Directus 11.17.4 deep/geometry/asset/authorization/settings/mail/SSRF guards; AI routes enabled with IP deny-list hardening.",
  );
}

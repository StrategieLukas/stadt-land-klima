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

const rasterUploadGuard = `
const slkRasterTypes = new Map([['image/jpeg','jpeg'],['image/png','png'],['image/webp','webp']]);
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
    const raster = (await import('sharp')).default(Buffer.concat(parts, length), {limitInputPixels:40000000, animated:true, failOn:'error'});
    const metadata = await raster.metadata();
    if (metadata.format !== format || (metadata.pages ?? 1) > 100) throw new InvalidPayloadError({reason:'Invalid raster image format'});
    if ((metadata.pages ?? 1) === 1) raster.autoOrient();
    const sanitized = await raster.toFormat(format).toBuffer();
    if (sanitized.length > maxBytes) throw new ContentTooLargeError();
    return sanitized;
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
    const slkReadPngDimensions = async () => {
      const slkBytes = Number(file.filesize);
      if (width == null && height == null && type === "image/png" && file.storage === "local" &&
          !range && Number.isSafeInteger(slkBytes) && slkBytes >= 33 && slkBytes <= 1048576) {
        const slkLoad = sharp.counters();
        if (slkLoad.queue + slkLoad.process <= env["ASSETS_TRANSFORM_MAX_CONCURRENT"]) {
          try {
            const stream = await storage.location(file.storage).read(file.filename_disk, {
              version, range: { start: 0, end: slkBytes - 1 }
            });
            const bytes = Buffer.alloc(slkBytes);
            let offset = 0;
            for await (const chunk of stream) {
              if (!Buffer.isBuffer(chunk) || offset + chunk.length > slkBytes) break;
              offset += chunk.copy(bytes, offset);
            }
            if (offset === slkBytes && bytes.toString("hex", 0, 8) === "89504e470d0a1a0a") {
              const metadata = await sharp(bytes, {
                limitInputPixels: Math.trunc(env["ASSETS_TRANSFORM_IMAGE_MAX_DIMENSION"] ** 2),
                failOn: env["ASSETS_INVALID_IMAGE_SENSITIVITY_LEVEL"]
              }).metadata();
              if (metadata.format === "png" && (metadata.pages ?? 1) === 1) {
                width = metadata.width;
                height = metadata.height;
              }
            }
          } catch {
            // Keep the original refusal for unreadable or malformed sources.
          }
        }
      }
    };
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
    [
      "dist/services/assets.js",
      assetDigest,
      "const { width, height } = file;",
      "if (!slkResizePng && width == null && height == null) await slkReadPngDimensions();",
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
        [
          "//#region src/services/files.ts",
          "import { Readable as SLKReadable } from 'node:stream';\n" +
            rasterUploadGuard +
            "//#region src/services/files.ts",
        ],
        [
          "\t\tconst disk = storage.location(payload.storage);",
          "\t\tconst format = slkRasterTypes.get(payload.type);\n" +
            "\t\tif (format) {\n" +
            "\t\t\tstream = SLKReadable.from([await slkCleanRaster(stream, format)]);\n" +
            "\t\t\tdelete payload.metadata;\n" +
            "\t\t}\n" +
            "\t\tconst disk = storage.location(payload.storage);",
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

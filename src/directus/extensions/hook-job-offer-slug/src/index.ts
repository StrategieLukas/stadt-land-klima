import { defineHook } from "@directus/extensions-sdk";
import type { ApiExtensionContext } from "@directus/types";
import { createError } from "@directus/errors";
import { isPageSlug, pageModes, pageSources } from "../../../../frontend/shared/pageRouting.ts";
import slugify from "slugify";

type Database = ApiExtensionContext["database"];

const JOB_OFFERS = "job_offers";
const MAX_BASE_LENGTH = 90;

const slugifyConfig = {
  replacement: "-",
  remove: undefined,
  lower: true,
  strict: true,
  locale: "de",
  trim: true,
} as const;

type Payload = Record<string, unknown> & {
  name?: unknown;
  role_title?: unknown;
  slug?: unknown;
};

type HookMeta = {
  collection?: string;
  keys?: Array<string | number>;
};

const createSlugFromNameCollections = new Set(["municipalities", "measures"]);
const updateSlugFromNameCollections = new Set(["municipalities", "measures"]);

function slugifyText(value: unknown): string {
  return slugify(String(value ?? ""), slugifyConfig);
}

function normalizeSlug(value: unknown): string {
  return slugifyText(value).slice(0, MAX_BASE_LENGTH).replace(/-+$/g, "");
}

async function makeUniqueSlug(database: Database, baseSlug: string, currentId?: string | number): Promise<string> {
  if (!baseSlug) return baseSlug;

  let slug = baseSlug;
  let suffix = 2;

  while (true) {
    const query = database(JOB_OFFERS).where({ slug }).select("id").first();

    if (currentId !== undefined) {
      query.andWhereNot("id", currentId);
    }

    const existing = await query;
    if (!existing) return slug;

    slug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }
}

async function getExistingJobOffer(
  database: Database,
  id: string | number,
): Promise<{ role_title?: string | null; slug?: string | null } | null> {
  const existing = await database(JOB_OFFERS).where({ id }).select("role_title", "slug").first();

  return existing ?? null;
}

const InvalidPage = createError("INVALID_PAGE", "Invalid or reserved page path, content source or placement.", 400);
const DuplicatePage = createError("DUPLICATE_PAGE", "A published page already uses this path.", 409);

async function validatePage(database: Database, payload: Payload, keys?: (string | number)[]) {
  const page = { ...payload };
  if (!keys && page.content_source == null && !page.contents) page.content_source = "blokkli";
  if (
    (page.content_source != null && !pageSources.some((source) => source === page.content_source)) ||
    (page.render_mode !== undefined && !pageModes.some((mode) => mode === page.render_mode))
  )
    throw new InvalidPage();
  if (!keys || Object.hasOwn(page, "slug")) {
    const slug =
      String(page.slug ?? "")
        .trim()
        .replace(/^\/(?!\/)|\/$/g, "") || (!keys ? slugifyText(page.name) : "");
    if (!isPageSlug(slug)) throw new InvalidPage();
    page.slug = slug;
  }
  if (keys && page.status !== "published" && page.slug === undefined) return page;
  // Directus invokes item filters inside its write transaction. Serialize publication
  // checks so two drafts cannot be published at the same path concurrently.
  await database.raw("select pg_advisory_xact_lock(hashtext('slk:pages:publish'))");
  const existing = keys ? await database("pages").whereIn("id", keys).select("id", "slug", "status") : [{}];
  const pending = new Set<string>();
  for (const row of existing) {
    if ((page.status ?? row.status) !== "published") continue;
    const slug = String(page.slug ?? row.slug ?? "");
    if (!isPageSlug(slug)) throw new InvalidPage();
    const conflict = database("pages").where({ slug, status: "published" }).select("id");
    if (row.id) conflict.whereNot("id", row.id);
    if (pending.has(slug) || (await conflict.first())) throw new DuplicatePage();
    pending.add(slug);
  }
  return page;
}

export default defineHook(({ filter }) => {
  filter("items.create", async (payload: Payload, meta: HookMeta, { database }) => {
    if (meta.collection === "pages") return validatePage(database, payload);
    if (meta.collection && createSlugFromNameCollections.has(meta.collection)) {
      return {
        ...payload,
        slug: slugifyText(payload.name),
      };
    }

    if (meta.collection !== JOB_OFFERS) return payload;

    const providedSlug = String(payload.slug ?? "").trim();
    const baseSlug = normalizeSlug(providedSlug || payload.role_title);

    return {
      ...payload,
      slug: await makeUniqueSlug(database, baseSlug),
    };
  });

  filter("items.update", async (payload: Payload, meta: HookMeta, { database }) => {
    if (meta.collection === "pages") return validatePage(database, payload, meta.keys ?? []);
    if (
      meta.collection &&
      updateSlugFromNameCollections.has(meta.collection) &&
      payload.name !== null &&
      payload.name !== undefined
    ) {
      return {
        ...payload,
        slug: slugifyText(payload.name),
      };
    }

    if (meta.collection !== JOB_OFFERS) return payload;

    const key = meta.keys?.length === 1 ? meta.keys[0] : undefined;
    const providedSlug = String(payload.slug ?? "").trim();

    if (providedSlug) {
      return {
        ...payload,
        slug: await makeUniqueSlug(database, normalizeSlug(providedSlug), key),
      };
    }

    if (key === undefined) return payload;

    const existing = await getExistingJobOffer(database, key);
    if (!existing || existing.slug) return payload;

    const roleTitle = payload.role_title ?? existing.role_title;

    return {
      ...payload,
      slug: await makeUniqueSlug(database, normalizeSlug(roleTitle), key),
    };
  });
});

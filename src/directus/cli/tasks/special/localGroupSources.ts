import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { z } from "zod";

export const partnerUrls = {
  fff: "https://fridaysforfuture.de/regionalgruppen/",
  ffb: "https://www.for-future-buendnis.de/?rest_route=/ffb/v1/groups",
  localzero: "https://umap.openstreetmap.fr/de/datalayer/493805/c7396644-5d60-4850-820b-079a5ebdfe43/",
};
export const partnerSchema = z.enum(["fff", "ffb", "localzero"]);
export type Partner = z.output<typeof partnerSchema>;
export const arsSchema = z.string().regex(/^(0[1-9]|1[0-6])\d{10}$/);

function link(value: string) {
  const url = URL.parse(value.trim());
  return value.length <= 2048 && /^https?:\/\//i.test(value.trim()) && url && !url.username && !url.password
    ? url.href
    : null;
}

export const sourceEntrySchema = z.object({
  key: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[a-zA-Z0-9._:-]+$/),
  name: z.string().trim().min(1).max(255),
  url: z.string().trim().transform(link).nullable(),
  place: z.string().trim().max(255).nullable().default(null),
  state: z.string().trim().max(255).nullable().default(null),
  ars: arsSchema.nullable().default(null),
});
export type SourceEntry = z.output<typeof sourceEntrySchema>;

export function locationKey(value: string) {
  return value
    .toLowerCase()
    .replaceAll("ß", "ss")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const states = [
  "Schleswig-Holstein",
  "Hamburg",
  "Niedersachsen",
  "Bremen",
  "Nordrhein-Westfalen",
  "Hessen",
  "Rheinland-Pfalz",
  "Baden-Württemberg",
  "Bayern",
  "Saarland",
  "Berlin",
  "Brandenburg",
  "Mecklenburg-Vorpommern",
  "Sachsen",
  "Sachsen-Anhalt",
  "Thüringen",
];
const stateAliases = new Map([
  ["lower-saxony", "Niedersachsen"],
  ["north-rhine-westphalia", "Nordrhein-Westfalen"],
  ["hesse", "Hessen"],
  ["rhineland-palatinate", "Rheinland-Pfalz"],
  ["baden-wurttemberg", "Baden-Württemberg"],
  ["bavaria", "Bayern"],
  ["saxony", "Sachsen"],
  ["saxony-anhalt", "Sachsen-Anhalt"],
  ["thuringia", "Thüringen"],
]);

export function stateCode(state: string | null) {
  if (!state) return null;
  const key = locationKey(state);
  const known = stateAliases.get(key);
  const index = states.findIndex((value) => value === known || locationKey(value) === key);
  return index < 0 ? null : String(index + 1).padStart(2, "0");
}

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;

function elements(node: Node, predicate: (element: Element) => boolean): Element[] {
  return "childNodes" in node
    ? node.childNodes.flatMap((child) => [
        ...("tagName" in child && predicate(child) ? [child] : []),
        ...elements(child, predicate),
      ])
    : [];
}

function text(node: Node): string {
  if ("value" in node) return node.value;
  return "childNodes" in node ? node.childNodes.map(text).join("") : "";
}

function attribute(element: Element, name: string) {
  return element.attrs.find((attribute) => attribute.name === name)?.value ?? "";
}

function hasClass(element: Element, name: string) {
  return attribute(element, "class").split(/\s+/).includes(name);
}

export function parseFff(html: string): SourceEntry[] {
  return elements(parse(html), (el) => hasClass(el, "su-spoiler")).flatMap((section) => {
    const title = elements(section, (el) => hasClass(el, "su-spoiler-title"))[0];
    const state = title ? text(title).trim() : "";
    if (!stateCode(state)) return [];
    return elements(section, (el) => hasClass(el, "wp-block-smt-wp-federal-state")).flatMap((list) =>
      elements(list, (el) => el.tagName === "li").flatMap((item) => {
        const label = elements(item, (el) => el.tagName === "b")[0];
        const place = label ? text(label).trim() : "";
        if (!place || locationKey(place) === locationKey(state)) return [];
        const anchors = elements(item, (el) => el.tagName === "a");
        const destination = ["website", "whatsapp"]
          .flatMap((type) =>
            anchors.filter((a) => text(a).trim().toLowerCase().startsWith(type)).map((a) => link(attribute(a, "href"))),
          )
          .find(Boolean);
        return [
          {
            key: `${locationKey(state)}:${locationKey(place)}`,
            name: `Fridays for Future ${place}`,
            url: destination ?? null,
            place,
            state,
            ars: null,
          },
        ];
      }),
    );
  });
}

const FfbSchema = z.object({
  gruppen: z
    .array(
      z.object({
        contact_id: z.union([z.string(), z.int()]),
        organization_name: z.string(),
        website: z.array(z.string()).nullish(),
      }),
    )
    .min(1),
});
export function parseFfb(input: unknown): SourceEntry[] {
  return FfbSchema.parse(input).gruppen.map((row) => ({
    key: String(row.contact_id),
    name: row.organization_name,
    url: row.website?.map(link).find(Boolean) ?? null,
    place: null,
    state: null,
    ars: null,
  }));
}

const LocalZeroSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z
    .array(
      z.object({
        id: z.union([z.string(), z.int()]),
        properties: z.object({ name: z.string(), state: z.string().nullish(), description: z.string().nullish() }),
      }),
    )
    .min(1),
});
export function parseLocalZero(input: unknown): SourceEntry[] {
  return LocalZeroSchema.parse(input).features.map(({ id, properties }) => {
    // uMap uses [[URL|label]] for links and {{URL|width}} for images.
    const websites = [...(properties.description ?? "").matchAll(/\[\[(https?:\/\/[^|\]\s]+)\|([^\]]+)\]\]/gi)];
    return {
      key: String(id),
      name: properties.name,
      url:
        websites.find((entry) => /^(?:website|webseite|homepage)$/i.test(entry[2].trim()))?.[1] ??
        websites[0]?.[1] ??
        null,
      place: properties.name.replace(/\s*zero$/i, "").trim(),
      state: properties.state ?? null,
      ars: null,
    };
  });
}

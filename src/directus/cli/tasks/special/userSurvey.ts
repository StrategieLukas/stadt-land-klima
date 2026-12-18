import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import readYamlFile from "../shared/readYamlFile.ts";

export const languages = z.enum(["de-DE", "en-GB", "it-IT"]);
const text = z.string().trim().min(1).max(180);
const choices = z.array(text).min(2);
const copy = z.object({
  title: text,
  description: z.string().min(1),
  submit: text,
  thanks: text,
  discovery: text,
  channels: choices,
  audience: text,
  groups: choices,
  other: text,
  design: text,
  features: text,
  scale: choices,
  wishes: text,
  participation: text,
  options: choices,
  barrier: text,
  reasons: choices,
  support: text,
});
const translations = readYamlFile(
  fileURLToPath(new URL("./userSurvey.yaml", import.meta.url)),
  z.record(languages, copy),
);

export function userSurvey(language: z.infer<typeof languages>) {
  const t = translations[language];
  const slug = { "de-DE": "umfrage", "en-GB": "survey", "it-IT": "sondaggio" }[language];
  const page = {
    id: randomUUID(),
    name: t.title,
    slug,
    status: "draft",
    content_source: "blokkli",
    render_mode: "standard",
  };
  function field(fieldName: string, label: string, options?: string[], required = false) {
    return {
      uuid: randomUUID(),
      bundle: "form_field",
      isVisible: true,
      options: { fieldName, fieldType: options ? "select" : "textarea", required, choices: options?.join("\n") ?? "" },
      props: {
        label: [{ uuid: randomUUID(), bundle: "form_label", isVisible: true, props: { text: label }, options: {} }],
      },
    };
  }
  const block = {
    uuid: randomUUID(),
    entity_type: "pages",
    entity_uuid: page.id,
    field_name: "content",
    bundle: "form",
    status: "published",
    sort_order: 0,
    options: { formKey: "newsletter_survey_" + language.slice(0, 2), sendCopy: false, submitLabel: t.submit },
    props: {
      title: t.title,
      description: t.description,
      successMessage: t.thanks,
      fields: [
        field("discovery", t.discovery, t.channels),
        field("audience", t.audience, t.groups),
        field("other", t.other),
        field("design", t.design, t.scale, true),
        field("features", t.features, t.scale, true),
        field("wishes", t.wishes),
        field("participation", t.participation, t.options),
        field("barrier", t.barrier, t.reasons),
        field("support", t.support),
      ],
    },
  };
  return { page, block };
}

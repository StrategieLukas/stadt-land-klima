import { createItem, readItems } from "@directus/sdk";
import { parseArgs } from "node:util";
import createDirectusClient from "./tasks/shared/createDirectusClient.ts";
import { languages, userSurvey } from "./tasks/special/userSurvey.ts";

const { values } = parseArgs({
  options: { language: { type: "string", default: "de-DE" }, create: { type: "boolean" } },
});
const { page, block } = userSurvey(languages.parse(values.language));
if (!values.create) {
  console.log(JSON.stringify({ page, block }, null, 2));
} else {
  const client = createDirectusClient<{ pages: (typeof page)[]; blocks: (typeof block)[] }>();
  const existing = await client.request(
    readItems("pages", { fields: ["id"], filter: { slug: { _eq: page.slug } }, limit: 1 }),
  );
  if (existing.length) {
    console.info("Survey slug already in use. No changes made.");
  } else {
    await client.request(createItem("pages", page));
    // Access to the block requires a published owner. The editor decides when
    // to publish the draft and no subsequent run overwrites their changes.
    await client.request(createItem("blocks", block));
    console.info(`Created draft /${page.slug} with form key ${block.options.formKey}.`);
  }
}

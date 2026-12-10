import assert from "node:assert/strict";
import { test } from "node:test";
import { ProjectFeedItemSchema, renderProjectFeed } from "../../../src/frontend/server/utils/projectFeed.js";

test("Erfolgsprojekte RSS uses canonical URLs, stable IDs and safe summaries", () => {
  const project = ProjectFeedItemSchema.parse({
    id: 21,
    slug: "waerme-netz",
    title: "Wärme & Mobilität",
    abstract: "**Wärme** & Verkehr. <script>removeMe()</script> &lt;img src=x&gt;\uffff",
    date_created: "2026-03-24T11:00:00+01:00",
    submitter_email: "private@example.org",
  });
  const site = "https://projects.example.org/path?token=ignored";
  const xml = renderProjectFeed([project], site);

  assert.match(xml, /<rss version="2\.0"/);
  assert.match(xml, /<atom:link href="https:\/\/projects\.example\.org\/projects\/feed\.xml" rel="self"/);
  assert.match(xml, /<title>Wärme &amp; Mobilität<\/title>/);
  assert.match(xml, /<link>https:\/\/projects\.example\.org\/projects\/waerme-netz<\/link>/);
  assert.match(xml, /<guid isPermaLink="false">https:\/\/projects\.example\.org\/projects#21<\/guid>/);
  assert.match(xml, /<pubDate>Tue, 24 Mar 2026 10:00:00 GMT<\/pubDate>/);
  assert.match(xml, /<description>Wärme &amp;amp; Verkehr\. &amp;lt;img src=x&amp;gt;<\/description>/);
  assert.doesNotMatch(xml, /removeMe|private@example\.org|token=|\uffff/);
  assert.match(
    renderProjectFeed([{ ...project, slug: "waerme-und-verkehr" }], site),
    /<guid isPermaLink="false">https:\/\/projects\.example\.org\/projects#21<\/guid>/,
  );
});

test("Erfolgsprojekte RSS handles empty feeds and omits unavailable optional fields", () => {
  const project = { id: 1, title: "Beispiel", slug: "example", abstract: null, date_created: null };
  const site = "https://stadt-land-klima.de";
  const xml = renderProjectFeed(
    [project, { ...project, id: 2, slug: "https://example.org" }, { ...project, id: 3, slug: "submit" }],
    site,
  );
  assert.equal((xml.match(/<item>/g) ?? []).length, 1);
  assert.equal((xml.match(/<description>/g) ?? []).length, 1);
  assert.doesNotMatch(xml, /<pubDate>/);
  assert.doesNotMatch(renderProjectFeed([], site), /<item>/);
});

import assert from "node:assert/strict";
import test from "node:test";
import { parseFfb, parseFff, parseLocalZero, sourceEntrySchema, stateCode } from "./localGroupSources.ts";

test("FFF reads local groups and prioritizes the website over a public WhatsApp link", () => {
  const groups = parseFff(`
    <div class="su-spoiler"><div class="su-spoiler-title">Deutschland</div>
      <div class="wp-block-smt-wp-federal-state"><li><b>Deutschland</b><a href="https://example.org">Website</a></li></div>
    </div>
    <div class="su-spoiler"><div class="su-spoiler-title">Baden-Württemberg</div>
      <ul><li><b>Baden-Württemberg</b><a href="https://example.org">Website</a></li></ul>
      <div class="wp-block-smt-wp-federal-state"><ul>
        <li><b>Bad Säckingen</b><a href="https://chat.whatsapp.com/example">WhatsApp</a></li>
        <li><b>Freiburg im Breisgau</b><a href="https://chat.whatsapp.com/example">WhatsApp</a>
          <a href="https://example.org/freiburg">Website</a></li>
        <li><b>Buchen</b><a href="javascript:alert(1)">Website</a></li>
      </ul></div>
    </div>
  `);
  assert.deepEqual(
    groups.map(({ place, url }) => [place, url]),
    [
      ["Bad Säckingen", "https://chat.whatsapp.com/example"],
      ["Freiburg im Breisgau", "https://example.org/freiburg"],
      ["Buchen", null],
    ],
  );
  assert.equal(stateCode(groups[0].state), "08");
});

test("For Future retains separate initiative IDs and excludes unsafe or credentialed destinations", () => {
  const records = parseFfb({
    gruppen: [
      {
        contact_id: 1,
        organization_name: "Parents For Future",
        website: ["https://user:password@example.org/", "https://example.org/a"],
      },
      { contact_id: 2, organization_name: "Scientists For Future", website: ["mailto:group@example.org"] },
    ],
  });
  assert.deepEqual(
    records.map(({ key, url }) => [key, url]),
    [
      ["1", "https://example.org/a"],
      ["2", null],
    ],
  );
  assert.throws(() => parseFfb({ gruppen: [] }));
});

test("LocalZero maps select a team website and keep the upstream feature key", () => {
  const [team] = parseLocalZero({
    type: "FeatureCollection",
    features: [
      {
        id: "ddRX6",
        properties: {
          name: "AhrensburgZero",
          state: "Schleswig-Holstein",
          description:
            "{{https://example.org/logo.png|200}} [[https://example.org/social|Instagram]] [[https://example.org/team|Website]]",
        },
      },
    ],
  });
  assert.equal(team.key, "ddRX6");
  assert.equal(team.place, "Ahrensburg");
  assert.equal(team.url, "https://example.org/team");
  assert.equal(stateCode(team.state), "01");
  assert.equal(sourceEntrySchema.parse({ ...team, ars: "010620001001" }).ars, "010620001001");
  assert.equal(sourceEntrySchema.safeParse({ ...team, ars: 10620001001 }).success, false);
});

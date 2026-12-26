import assert from "node:assert/strict";
import type { Browser } from "playwright";
import { gotoDirectusContent, loginDirectus, newContext } from "../lib/browser.js";
import type { TestFixture } from "../lib/fixture.js";

export async function assertStructuredRatings(browser: Browser, fixture: TestFixture) {
  const { localteamMember: member, config } = fixture;
  const [row] = await member.client.readItems<{ id: string }>("ratings_measures", {
    fields: ["id"],
    filter: {
      source: { _starts_with: "https://stadt-land-klima.de/automated-test/" + config.runId + "/" },
      applicable: { _eq: true },
      assessment_draft: { _null: true },
    },
    limit: 1,
  });
  assert.ok(row);
  const context = await newContext(browser, { reducedMotion: "reduce" });
  try {
    const page = await context.newPage();
    await loginDirectus(page, config.backendUrl, member.email, member.password);
    // Local catalogues vary. Map just the measure identifiers in Studio and
    // exercise the real private draft API on a disposable team rating.
    let measure = "EN_07";
    await page.route(
      (url) =>
        url.pathname.startsWith("/items/measures/") &&
        !!url.searchParams.get("fields")?.includes("catalog_version.name"),
      async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        await route.fulfill({
          response,
          json: { data: { ...body.data, measure_id: measure, catalog_version: { name: "v1.0" } } },
        });
      },
    );
    const open = () => gotoDirectusContent(page, config.backendUrl, "ratings_measures", row.id);
    const dialogue = page.getByTestId("rating-dialogue");
    const readCopy = async () =>
      (await member.client.readItem<{ assessment_draft: unknown }>("ratings_measures", row.id, ["assessment_draft"]))
        .assessment_draft;
    const clear = (expected: unknown) =>
      member.client.request("PATCH", "/items/ratings_measures", {
        body: [{ id: row.id, assessment_draft: { expected, next: null } }],
        query: { fields: "id" },
      });
    const saved = async () => {
      await dialogue.getByText("Entwurf gespeichert", { exact: true }).waitFor();
      const item = await member.client.readItem<{ assessment_draft: { answers: unknown } }>(
        "ratings_measures",
        row.id,
        ["assessment_draft"],
      );
      return item.assessment_draft.answers;
    };
    await open();
    await dialogue.getByText("Ja", { exact: true }).click();
    const input = dialogue.locator('[data-question="share"] input');
    await input.fill("70,5");
    await dialogue.getByText(/75 %/).waitFor();
    assert.deepEqual(await saved(), { monitor: true, share: 70.5 });
    await input.fill("100");
    assert.deepEqual(await saved(), { monitor: true, share: 100 });
    await input.fill("101");
    assert.equal(await input.getAttribute("aria-invalid"), "true");
    assert.deepEqual(await saved(), { monitor: true, share: 100 });
    await open();
    assert.equal(await input.inputValue(), "100");
    await input.fill("");
    assert.deepEqual(await saved(), { monitor: true });
    await input.fill("100");
    assert.deepEqual(await saved(), { monitor: true, share: 100 });
    await open();
    assert.equal(await input.inputValue(), "100");
    await dialogue.getByText("Nein", { exact: true }).click();
    assert.deepEqual(await saved(), { monitor: false });
    await dialogue.getByText("Ja", { exact: true }).click();
    assert.equal(await input.inputValue(), "");
    assert.deepEqual(await saved(), { monitor: true });

    measure = "EN_09";
    await page.setViewportSize({ width: 390, height: 844 });
    await open();
    // Switching the synthetic tree must leave the incompatible working copy intact.
    await dialogue
      .getByRole("alert")
      .filter({ hasText: /vorhandene Entwurf/ })
      .waitFor();
    const incompatible = await readCopy();
    await clear(incompatible);
    await clear(incompatible);
    await open();
    const group = dialogue.locator('[data-question="membership"]');
    await group.getByText("In beiden Verbänden", { exact: true }).click();
    await dialogue.getByText(/25 %/).waitFor();
    assert.deepEqual(await saved(), { membership: "both" });
    await page.keyboard.press("ArrowUp");
    assert.deepEqual(await saved(), { membership: "renewables" });
    await open();
    assert.ok(await group.locator('input[value="renewables"]').isChecked());
    assert.ok(await group.evaluate((node) => node.scrollWidth <= node.clientWidth));

    // Two editors using the same baseline must not both commit their changes.
    const read = async () =>
      (
        await member.client.readItem<{ assessment_draft: { answers: { membership: string } } }>(
          "ratings_measures",
          row.id,
          ["assessment_draft"],
        )
      ).assessment_draft;
    const expected = await read();
    const save = (membership: string) =>
      member.client.request("PATCH", "/items/ratings_measures", {
        body: [{ id: row.id, assessment_draft: { expected, next: { ...expected, answers: { membership } } } }],
        query: { fields: "id" },
      });
    const edits = ["both", "gas"];
    const results = await Promise.allSettled(edits.map(save));
    assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
    const rejected = results.find((result) => result.status === "rejected");
    assert.match(String(rejected?.reason), /409/);
    const winner = edits[results.findIndex(({ status }) => status === "fulfilled")]!;
    assert.equal((await read()).answers.membership, winner);
    await save(winner);
    await assert.rejects(save("none"), /409/);
    assert.equal((await read()).answers.membership, winner);
    await assert.rejects(clear(expected), /409/);
    await assert.rejects(member.client.updateItem("ratings_measures", row.id, { assessment_draft: null }), /409/);
    const latest = await read();
    assert.equal(latest.answers.membership, winner);
    await dialogue.locator("details summary").click();
    await dialogue.locator("details textarea").fill("Unsaved text for recovery");
    await dialogue.getByRole("alert").waitFor();
    const recovery = dialogue.locator("textarea[readonly]");
    assert.ok((await recovery.inputValue()).includes("Unsaved text for recovery"));
    await dialogue.getByRole("button", { name: "Text zum Kopieren auswählen" }).click();
    assert.ok(
      await recovery.evaluate(
        (el: HTMLTextAreaElement) => el.selectionEnd === el.value.length && el.selectionStart === 0,
      ),
    );
    assert.deepEqual(await read(), latest);
    await clear(latest);
  } finally {
    await context.close();
  }
}

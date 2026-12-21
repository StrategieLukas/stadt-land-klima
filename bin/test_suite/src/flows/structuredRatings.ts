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
    await input.fill("101");
    assert.equal(await input.getAttribute("aria-invalid"), "true");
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
    const group = dialogue.locator('[data-question="membership"]');
    await group.getByText("In beiden Verbänden", { exact: true }).click();
    await dialogue.getByText(/25 %/).waitFor();
    assert.deepEqual(await saved(), { membership: "both" });
    await page.keyboard.press("ArrowUp");
    assert.deepEqual(await saved(), { membership: "renewables" });
    await open();
    assert.ok(await group.locator('input[value="renewables"]').isChecked());
    assert.ok(await group.evaluate((node) => node.scrollWidth <= node.clientWidth));
  } finally {
    await context.close();
  }
}

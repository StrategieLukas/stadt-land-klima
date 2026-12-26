import { fileURLToPath } from "node:url";
import { reloadPage, visitPage } from "../lib/browserPacing.js";
import { MunicipalityPageSchema, StatisticsSchema } from "../../../../src/frontend/shared/contracts/municipality.ts";
import { MunicipalityUpdatesSchema } from "../../../../src/frontend/shared/contracts/municipalityUpdates.js";
import type { Browser } from "playwright";
import { assert, assertEqual, assertIncludes } from "../lib/assert.js";
import { gotoDirectusContent, loginDirectus, newContext, waitForHydration } from "../lib/browser.js";
import type { TestFixture } from "../lib/fixture.js";
import type { TestRunner } from "../lib/runner.js";
import { waitFor } from "../lib/wait.js";

export async function runMunicipalityPublishingFlow(runner: TestRunner, fixture: TestFixture, browser: Browser) {
  const { admin, localteamMember: member, localteamAdmin: owner } = fixture;
  const originalMember = await admin.request<{ verified: boolean }>("GET", `/users/${member.id}`, {
    query: { fields: "verified" },
  });
  const originalOwner = await admin.request<{ verified: boolean }>("GET", `/users/${owner.id}`, {
    query: { fields: "verified" },
  });
  const catalog = await admin.createItem<{ id: string }>("measure_catalog", {
    name: `publishing-${fixture.config.runId}`,
    hidden: false,
    isCurrentFrontend: false,
    isCurrentBackend: false,
  });
  const ids: string[] = [];
  let scoreId = "";
  const score = () =>
    admin.readItem<{ published: boolean; preview_enabled: boolean; percentage_rated: string | number }>(
      "municipality_scores",
      scoreId,
      ["published", "preview_enabled", "percentage_rated"],
    );
  try {
    for (let index = 0; index < 2; index++) {
      const measure = await admin.createItem<{ id: string }>("measures", {
        name: `Publication measure ${index} ${fixture.config.runId}`,
        measure_id: `PUB-${index}`,
        slug: `publishing-${index}-${fixture.config.runId}`,
        catalog_version: catalog.id,
        status: "published",
        sector: "energy",
        weight: 1,
        choices_rating: "0",
        must_be_rated_again: false,
        description_about: "Publication regression description",
        description_evaluation_criteria: "Publication regression criteria",
        description_verification: "Publication regression verification",
      });
      ids.push(measure.id);
    }
    const initialScores = await admin.readItems<{ id: string }>("municipality_scores", {
      filter: { municipality: { _eq: fixture.municipality.id }, catalog_version: { _eq: catalog.id } },
      fields: ["id"],
      limit: 1,
    });
    if (!initialScores.length)
      await admin.createItem("municipality_scores", {
        municipality: fixture.municipality.id,
        catalog_version: catalog.id,
      });
    scoreId = (
      await waitFor("publication fixture score", async () => {
        const rows = await admin.readItems<{ id: string }>("municipality_scores", {
          filter: { municipality: { _eq: fixture.municipality.id }, catalog_version: { _eq: catalog.id } },
          fields: ["id"],
          limit: 1,
        });
        return rows[0];
      })
    ).id;
    const panels = await admin.request<{ name: string; options: { filter: Record<string, unknown> } }[]>(
      "GET",
      "/panels",
      {
        query: { fields: "name,options", limit: -1 },
      },
    );
    async function checkProgress(expected: string) {
      for (const stage of ["noch nicht angefangen", "in Arbeit", "fertig"]) {
        const panel = panels.find((p) => p.name === `Davon ${stage} (beta)`);
        assert(panel, `Missing progress panel for ${stage}`);
        // Run the imported filters against this disposable catalogue without changing the site's current version.
        const filter = JSON.parse(JSON.stringify(panel.options.filter), (key, value) =>
          key === "_eq" && value === "beta" ? `publishing-${fixture.config.runId}` : value,
        );
        const rows = await admin.readItems("municipalities", {
          fields: ["id"],
          filter: { ...filter, id: { _eq: fixture.municipality.id } },
          limit: 1,
        });
        assertEqual(rows.length, stage === expected ? 1 : 0, `Dashboard panel "${stage}" during "${expected}"`);
      }
    }
    await checkProgress("noch nicht angefangen");
    const ratings = await waitFor("publication fixture ratings", async () => {
      const rows = await admin.readItems<{ id: string }>("ratings_measures", {
        filter: { localteam_id: { _eq: fixture.localteam.id }, measure_id: { _in: ids } },
        fields: ["id"],
        limit: 10,
      });
      return rows.length === 2 ? rows : false;
    });
    await admin.updateUser(member.id, { verified: false });
    await admin.updateUser(owner.id, { verified: true });
    await runner.step(
      "Publishing: verified team admin cannot authorize an unverified member; API errors explain verification",
      async () => {
        for (const patch of [{ published: true }, { preview_enabled: true }]) {
          let error = "";
          try {
            await member.client.updateItem("municipality_scores", scoreId, patch);
          } catch (caught) {
            error = String(caught);
          }
          assertIncludes(error, "anti-spam", "API must explain verification");
          assertIncludes(error, "info@stadt-land-klima.de", "API must supply verification contact");
        }
        assertEqual((await score()).published, false, "Unverified writes must not publish");
      },
    );
    await admin.updateUser(owner.id, { verified: false });
    await admin.updateUser(member.id, { verified: true });
    await runner.step(
      "Publishing: verified member can enable incomplete private preview without publishing",
      async () => {
        const url = `${fixture.config.frontendUrl}/api/previews/municipality/${fixture.municipality.slug}?v=${encodeURIComponent(`publishing-${fixture.config.runId}`)}`;
        const headers = { "x-preview-token": fixture.municipality.preview_token! };
        assertEqual((await fetch(url, { headers })).status, 404, "Disabled preview must reject even a valid token");
        await member.client.updateItem("municipality_scores", scoreId, { preview_enabled: true });
        const row = await score();
        assertEqual(row.published, false, "Preview must not publish");
        assertEqual(row.preview_enabled, true, "Verified member may preview regardless of admin verification");
        const response = await fetch(url, { headers });
        assertEqual(response.status, 200, "Enabled incomplete preview must load");
        assert(response.headers.get("cache-control")?.includes("no-store"), "Preview must not be cached");
        const body = await response.json();
        assert(body.previewAuthorized === true, "Token must authorize preview");
        assert(
          !JSON.stringify(body).includes(fixture.municipality.preview_token!),
          "Stored token must not be serialized",
        );
        assertEqual(
          (await fetch(url, { headers: { "x-preview-token": "wrong-token-with-enough-characters" } })).status,
          404,
          "Wrong token must be rejected",
        );
        const previewContext = await newContext(browser);
        try {
          const page = await previewContext.newPage();
          await visitPage(
            page,
            `${fixture.config.frontendUrl}/municipalities/${fixture.municipality.slug}?v=${encodeURIComponent(`publishing-${fixture.config.runId}`)}&preview=${fixture.municipality.preview_token}`,
            { waitUntil: "domcontentloaded" },
          );
          await page.getByText(`Vorschau: „${fixture.municipalityName}“`, { exact: true }).waitFor({ timeout: 20_000 });
          await waitForHydration(page);
          const sector = page
            .locator('[name^="sector-"]:visible')
            .filter({ has: page.locator('[name="measure-PUB-0"]') })
            .first();
          await sector.locator('input[name="sectors-accordion"]').check();
          await sector.getByText("Noch nicht bewertet", { exact: true }).first().waitFor();
          const unrated = sector.locator('[name="measure-PUB-0"]');
          await unrated.locator('input[type="checkbox"]').check();
          await unrated.getByText("Noch nicht bewertet", { exact: true }).waitFor();
          assert(
            (await page.getByTestId("municipality-locked-assessment").count()) === 0,
            "Enabled incomplete preview must render instead of the locked page",
          );
        } finally {
          await previewContext.close();
        }
      },
    );
    await runner.step(
      "Publishing: direct API cannot bypass completion using cached or submitted percentages",
      async () => {
        // Simulate stale cached completeness; the filter must check actual assessments.
        await admin.updateItem("municipality_scores", scoreId, { percentage_rated: 100 });
        let error = "";
        try {
          await member.client.updateItem("municipality_scores", scoreId, { published: true });
        } catch (caught) {
          error = String(caught);
        }
        assertIncludes(error, "100%", "Server must require complete assessments");
        assertEqual((await score()).published, false, "Cached percentage must not grant publication");
      },
    );
    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      // Exercise the real Studio bundle without sending automated traffic to OSM.
      const tiles: { url: string; referer?: string | undefined; credentials: boolean }[] = [];
      await page.route(/^https?:\/\/(?:[a-z]+\.)?tile\.openstreetmap\.org\//i, async (route) => {
        const headers = await route.request().allHeaders();
        tiles.push({
          url: route.request().url(),
          referer: headers.referer,
          credentials: Boolean(headers.cookie || headers.authorization),
        });
        await route.fulfill({
          path: fileURLToPath(
            new URL("../../../../src/frontend/public/SLK-favicon/favicon-256x256.png", import.meta.url),
          ),
          headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=604800" },
        });
      });
      await loginDirectus(page, fixture.config.backendUrl, member.email, member.password);
      await gotoDirectusContent(page, fixture.config.backendUrl, "municipalities", fixture.municipality.id);
      await runner.step("Studio map: canonical tile URL, origin-only referrer and visible attribution", async () => {
        const credit = page.locator('.mapboxgl-map a[href="https://www.openstreetmap.org/copyright"]').first();
        await credit.waitFor({ state: "visible", timeout: 20000 });
        assert(tiles.length > 0, "Studio should request the visible map");
        for (const tile of tiles) {
          assert(
            /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/.test(tile.url),
            "Use the canonical tile host and path",
          );
          assertEqual(tile.referer, new URL(fixture.config.backendUrl).origin + "/", "Only send the Studio origin");
          assert(!tile.credentials, "No credentials on tiles");
        }
      });
      const row = page
        .locator(".municipality-scores-publisher .scores-row")
        .filter({ hasText: `publishing-${fixture.config.runId}` })
        .first();
      await row.waitFor({ state: "visible" });
      await runner.step(
        "Publishing UI: controls stay clickable and explain incomplete work and revoked verification",
        async () => {
          // Revoke after page load to exercise fresh verification rather than cached UI state.
          await admin.updateUser(member.id, { verified: false });
          await row.locator('[data-publication-control="published"]').click();
          await page.getByRole("dialog").waitFor();
          const message = await page.getByRole("dialog").innerText();
          assertIncludes(message, "Anti-Spam", "Dialog must explain anti-spam verification");
          assertIncludes(message, "info@stadt-land-klima.de", "Dialog must supply verification contact");
          await page.keyboard.press("Escape");
          await admin.updateUser(member.id, { verified: true });
          await admin.updateItem("municipality_scores", scoreId, { percentage_rated: 99 });
          await reloadPage(page);
          await row.locator('[data-publication-control="published"]').click();
          await page.getByRole("dialog").waitFor();
          assertIncludes(
            await page.getByRole("dialog").innerText(),
            "100 %",
            "Incomplete click must explain requirement",
          );
          await page.keyboard.press("Escape");
          await row.locator('[data-publication-control="preview_enabled"]').click();
          await waitFor("preview disabled by checkbox", async () => !(await score()).preview_enabled);
          await row.locator('[data-publication-control="preview_enabled"]').click();
          await waitFor("preview enabled by checkbox", async () => (await score()).preview_enabled);
          const previewLink = row.getByRole("link", { name: "Vorschau öffnen" });
          await previewLink.waitFor({ state: "visible" });
          const target = new URL((await previewLink.getAttribute("href"))!);
          assertEqual(
            target.searchParams.get("v"),
            `publishing-${fixture.config.runId}`,
            "Preview link must select its table row catalogue",
          );
          assertEqual(
            target.searchParams.get("preview"),
            fixture.municipality.preview_token!,
            "Preview link must use only its own municipality credential",
          );
          assertEqual(
            await previewLink.getAttribute("rel"),
            "noopener noreferrer",
            "Preview links must suppress referrers",
          );
        },
      );
    } finally {
      await context.close();
    }
    await runner.step(
      "Publishing: complete preview stays unpublished until explicit publication; clearing preview preserves publication",
      async () => {
        for (const [index, rating] of ratings.entries()) {
          await admin.updateItem("ratings_measures", rating.id, {
            approved: true,
            applicable: true,
            rating: "1",
            status: "published",
          });
          if (index === 0) {
            await waitFor("partial assessment", async () => Number((await score()).percentage_rated) === 50);
            await checkProgress("in Arbeit");
            const response = await fetch(
              `${fixture.config.frontendUrl}/api/public/stats/publishing-${fixture.config.runId}?view=statistics`,
            );
            assertEqual(response.status, 200, "Aggregate progress must be available");
            const raw = await response.json();
            const statistics = StatisticsSchema.pick({ participation: true }).parse(raw);
            assert(
              statistics.participation?.some((group) => group.inProgress > 0),
              "Unpublished progress contributes to aggregate counts",
            );
            assert(!JSON.stringify(raw).includes(fixture.municipality.id), "Draft identities stay private");
            assert(!JSON.stringify(raw).includes(owner.id), "Administrator IDs stay private");
          }
        }
        await waitFor("complete assessment", async () => Number((await score()).percentage_rated) === 100);
        await checkProgress("fertig");
        assertEqual((await score()).published, false, "Completion must not auto-publish preview");
        await member.client.updateItem("municipality_scores", scoreId, { published: true });
        await member.client.updateItem("municipality_scores", scoreId, { preview_enabled: false });
        assertEqual((await score()).published, true, "Disabling preview must not unpublish complete work");
      },
    );
    await runner.step("Publishing history: published updates persist and disappear while unpublished", async () => {
      const params = new URLSearchParams({
        municipality: fixture.municipality.slug!,
        v: `publishing-${fixture.config.runId}`,
      });
      const url = `${fixture.config.frontendUrl}/api/public/municipality-updates?${params}`;
      const readHistory = async () => {
        const response = await fetch(url);
        assertEqual(response.status, 200, "History must load through the private-service DTO");
        return MunicipalityUpdatesSchema.parse(await response.json()).updates;
      };
      const waitForEntries = async (count: number) =>
        waitFor("persisted assessment history", async () => {
          const entries = await admin.readItems<{ id: string }>("municipality_rating_updates", {
            filter: { score: { _eq: scoreId } },
            fields: ["id"],
            limit: 10,
          });
          return entries.length === count;
        });
      await waitForEntries(1);
      const detail = async () => {
        const response = await fetch(
          `${fixture.config.frontendUrl}/api/public/municipalities/${fixture.municipality.slug}?v=publishing-${fixture.config.runId}`,
        );
        assertEqual(response.status, 200, "Published detail responds");
        const body = await response.json();
        assert(!JSON.stringify(body).includes("assessment_snapshot"), "Private snapshot must stay private");
        return MunicipalityPageSchema.parse(body).directusData.municipalityScore;
      };
      const initial = await detail();
      assert(
        !!initial?.assessedAt && initial.changes?.length === 0,
        "First publication shows the real edit date without a movement",
      );
      const first = await readHistory();
      assertEqual(first.length, 1, "First explicit publication creates one permanent entry");
      await admin.updateItem("ratings_measures", ratings[0]!.id, {
        current_progress: "Updated public assessment text",
      });
      await waitForEntries(2);
      const changed = await readHistory();
      const revised = await detail();
      assert(
        !!revised?.assessedAt && revised.changes?.length === 0,
        "Text edits refresh the date without inventing score movement",
      );
      assertEqual(changed.length, 2, "Public text changes are recorded even if the score stays the same");
      assert(
        changed.some((entry) => entry.id === first[0]!.id),
        "Existing entries must remain immutable",
      );
      await admin.updateItem("ratings_measures", ratings[0]!.id, { status: "draft" });
      await waitFor(
        "draft rating with a numeric value is excluded",
        async () => Number((await score()).percentage_rated) === 50,
      );
      assertEqual(await detail(), undefined, "Draft ratings cannot sustain a public score");
      await admin.updateItem("ratings_measures", ratings[0]!.id, { status: "published" });
      await waitFor(
        "published rating restores completion",
        async () => Number((await score()).percentage_rated) === 100,
      );
      await admin.updateItem("ratings_measures", ratings[0]!.id, { rating: null });
      await waitFor(
        "incomplete assessment after clearing",
        async () => Number((await score()).percentage_rated) === 50,
      );
      assertEqual(
        await detail(),
        undefined,
        "Incomplete published assessments must disappear from the public response",
      );
      await admin.updateItem("ratings_measures", ratings[0]!.id, { rating: "1" });
      await waitFor("restored private assessment baseline", async () => {
        const [latest] = await admin.readItems<{
          assessment_snapshot: Record<string, { row: string; cleared: string | null }>;
        }>("municipality_rating_updates", {
          filter: { score: { _eq: scoreId } },
          fields: ["assessment_snapshot"],
          sort: ["-occurred_at", "-id"],
          limit: 1,
        });
        return Object.values(latest?.assessment_snapshot ?? {}).some(
          (item) => item.row === ratings[0]!.id && !!item.cleared,
        );
      });
      assertEqual((await readHistory()).length, 2, "Restoring the same rating must not create a public event");
      await admin.updateItem("ratings_measures", ratings[0]!.id, { rating: "0" });
      await waitForEntries(3);
      const movement = await detail();
      assert(
        movement?.changes?.length === 1 && movement.changes[0]?.before === 1 && movement.changes[0].after === 0,
        "A real drop to zero appears once",
      );
      const historyContext = await newContext(browser, { reducedMotion: "reduce" });
      try {
        const historyPage = await historyContext.newPage();
        await visitPage(
          historyPage,
          `${fixture.config.frontendUrl}/municipalities/${fixture.municipality.slug}?v=publishing-${fixture.config.runId}`,
          { waitUntil: "domcontentloaded" },
        );
        await waitForHydration(historyPage);
        const feed = historyPage.locator('[data-testid="rating-changes"]:visible');
        await feed.getByText("Verschlechtert", { exact: true }).waitFor();
        const link = feed.getByRole("link", { name: /Publication measure/ });
        const hash = await link.getAttribute("href");
        assert(hash?.startsWith("#measure-PUB-"), "The movement must link to the affected measure");
        await link.click();
        await historyPage
          .locator(`[name="${hash!.slice(1)}"]:visible input:checked`)
          .first()
          .waitFor();
      } finally {
        await historyContext.close();
      }
      await admin.updateItem("ratings_measures", ratings[0]!.id, { rating: "1", is_correction: true });
      await waitForEntries(4);
      const correction = await detail();
      assertEqual(correction?.changes?.length, 1, "Corrections must not create progress events");
      await member.client.updateItem("municipality_scores", scoreId, { published: false });
      assertEqual((await readHistory()).length, 0, "Unpublished assessments must hide their entire history");
      assertEqual(
        (
          await fetch(
            `${fixture.config.frontendUrl}/api/public/municipalities/${fixture.municipality.slug}/social-image?v=${encodeURIComponent(`publishing-${fixture.config.runId}`)}`,
          )
        ).status,
        404,
        "Unpublished assessments cannot produce social preview images",
      );
      assertEqual(
        (
          await fetch(`${fixture.config.frontendUrl}/api/pdf/municipality/${fixture.municipality.slug}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ catalogVersion: `publishing-${fixture.config.runId}` }),
          })
        ).status,
        404,
        "Unpublished assessments cannot produce public PDFs",
      );
      await member.client.updateItem("municipality_scores", scoreId, { published: true });
      await waitForEntries(5);
      assertEqual((await detail())?.assessedAt, correction?.assessedAt, "Republication leaves the edit date unchanged");
      const republished = await readHistory();
      assertEqual(republished.length, 5, "Republishing appends an entry and restores the retained history");
      assert(
        republished.some((entry) => entry.id === first[0]!.id),
        "Republishing preserves the original publication entry",
      );
      await member.client.updateItem("municipality_scores", scoreId, { published: false });
    });
  } finally {
    await admin.updateUser(member.id, { verified: originalMember.verified });
    await admin.updateUser(owner.id, { verified: originalOwner.verified });
    // Fixture teardown removes generated scores/ratings for the owned municipality.
    for (const id of ids) await admin.deleteItem("measures", id);
    await admin.deleteItem("measure_catalog", catalog.id);
  }
}

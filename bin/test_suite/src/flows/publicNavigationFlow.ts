import { assertCampaign } from "./campaign.js";
import { visitPage } from "../lib/browserPacing.js";
import { assertPageComposition } from "./pageComposition.js";
import { solveMathChallenge, solveNativeAltcha } from "../lib/captcha.js";
import { randomUUID } from "node:crypto";
import type { Browser, Page } from "playwright";
import { assert, assertIncludes, assertNotIncludes } from "../lib/assert.js";
import { waitFor } from "../lib/wait.js";
import { newContext, waitForHydration, collectPublicPageErrors } from "../lib/browser.js";
import { assertNoCredentialFields } from "../lib/disclosure.js";
import { assertMunicipalityDetailLayout } from "../lib/municipalityDetail.js";
import { assertResponsivePageLayouts } from "../lib/pageLayout.js";
import type { TestFixture } from "../lib/fixture.js";
import type { TestRunner } from "../lib/runner.js";

/** Exercise the public read paths removed from the browser SDK, with real CMS data. */
export async function runPublicNavigationFlow(runner: TestRunner, fixture: TestFixture, browser: Browser) {
  const { admin, config } = fixture;
  const created: { collection: string; id: string | number }[] = [];
  async function create(collection: string, data: Record<string, unknown>) {
    const row = await admin.createItem<{ id: string | number }>(
      collection,
      collection === "measures"
        ? {
            weight: 1,
            description_about: "Public regression description",
            description_evaluation_criteria: "Public regression criteria",
            description_verification: "Public regression verification",
            choices_rating: "0",
            ...data,
          }
        : data,
    );
    created.push({ collection, id: row.id });
    if (collection === "measures" && typeof data.slug === "string") {
      await admin.updateItem(collection, row.id, { slug: data.slug });
    }
    return row;
  }
  async function json(path: string) {
    const response = await fetch(`${config.frontendUrl}${path}`);
    assert(response.ok, `${path} must succeed, got ${response.status}`);
    const result = await response.json();
    assertNoCredentialFields(result, path);
    return result;
  }
  async function clientNavigate(page: Page, path: string) {
    await page.evaluate(async (target) => {
      const root = document.querySelector("#nuxt-root") as Element & {
        __vue_app__?: { config: { globalProperties: { $router?: { push: (path: string) => Promise<unknown> } } } };
      };
      const router = root?.__vue_app__?.config.globalProperties.$router;
      if (!router) throw new Error("Hydrated Nuxt router is required for client navigation");
      await router.push(target);
    }, path);
    await page.waitForURL((url) => url.pathname + url.search + url.hash === path);
    assert(
      await page.evaluate(() => Boolean((window as unknown as Record<string, unknown>).publicNavigationMarker)),
      "Navigation must preserve the browser document",
    );
  }
  const slug = `public-regression-${config.runId}`;
  const firstTitle = `Public energy ${config.runId}`;
  const secondTitle = `Public buildings ${config.runId}`;
  const newsTitle = `Public news ${config.runId}`;
  const timelineDay = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
  const hidden = `PRIVATE-CONTENT-${config.runId}`;
  const context = await newContext(browser);
  try {
    const [energySector] = await admin.readItems<{ icon: string | null; icon_dark: string | null }>("sectors", {
      filter: { slug: { _eq: "energy" } },
      fields: ["icon", "icon_dark"],
      limit: 1,
    });
    assert(energySector?.icon, "The seeded energy sector must have its CMS icon");
    assert(energySector.icon_dark, "The seeded energy sector must have transparent artwork");
    const energyIconSelector = `img[src$="/assets/${energySector.icon}"]`;
    await admin.updateUser(fixture.localteamAdmin.id, { verified: true });
    const climateRegion = "Mittelgebirgsvorland";
    await admin.updateItem("municipalities", fixture.municipality.id, { climate_region_type: climateRegion });
    const catalog = await create("measure_catalog", {
      name: slug,
      hidden: false,
      isCurrentFrontend: false,
      isCurrentBackend: false,
    });
    const secondCatalog = await create("measure_catalog", {
      name: `${slug}-second`,
      hidden: false,
      isCurrentFrontend: false,
      isCurrentBackend: false,
    });
    const unscored = await create("measure_catalog", {
      name: `${slug}-unscored`,
      hidden: false,
      isCurrentFrontend: false,
      isCurrentBackend: false,
    });
    const unscoredTitle = `No social score ${config.runId}`;
    await create("measures", {
      slug: `${slug}-unscored`,
      name: unscoredTitle,
      measure_id: "EN-UNSCORED",
      sector: "energy",
      status: "published",
      catalog_version: unscored.id,
    });
    const measure = await create("measures", {
      slug,
      name: firstTitle,
      measure_id: "EN-PUBLIC",
      sector: "energy",
      status: "published",
      catalog_version: catalog.id,
      choices_rating: "7",
      impact: 4,
      social_impact: 0,
      description_about: "Public regression measure description",
      description_evaluation_criteria: "<ul>\n<li>First criterion</li>\n<li>Second criterion</li>\n</ul>",
    });
    await create("measures", {
      slug: `${slug}-buildings`,
      name: secondTitle,
      measure_id: "GB-PUBLIC",
      sector: "buildings",
      status: "published",
      catalog_version: catalog.id,
    });
    const newSector = await create("sectors", {
      slug: `${slug}-adaptation`,
      title: "Test climate adaptation",
      description: "**Test climate adaptation**",
      sort: 70,
    });
    const secondVersion = await create("measures", {
      slug,
      name: `Second version ${config.runId}`,
      measure_id: "EN-PUBLIC",
      sector_id: newSector.id,
      status: "published",
      catalog_version: secondCatalog.id,
      social_impact: 5,
    });
    await create("measures", {
      slug: `${slug}-draft`,
      name: hidden,
      measure_id: "EN-DRAFT",
      sector: "energy",
      status: "draft",
      catalog_version: catalog.id,
    });
    const score = await create("municipality_scores", {
      municipality: fixture.municipality.id,
      catalog_version: catalog.id,
      percentage_rated: 100,
      score_total: 75,
    });
    const generatedRatings = await waitFor("generated public comparison ratings", async () => {
      const rows = await admin.readItems<{ id: string }>("ratings_measures", {
        filter: {
          localteam_id: { _eq: fixture.localteam.id },
          measure_id: { catalog_version: { _eq: catalog.id }, status: { _eq: "published" } },
        },
        fields: ["id"],
        limit: -1,
      });
      return rows.length === 2 ? rows : false;
    });
    for (const rating of generatedRatings)
      await admin.updateItem("ratings_measures", rating.id, {
        rating: "0.75",
        applicable: true,
        approved: true,
        status: "published",
      });
    await admin.updateItem("municipalities", fixture.municipality.id, {
      municipality_type: "big_city",
      ars: "110000000001",
      geolocation: { type: "Point", coordinates: [13.405, 52.52] },
    });
    await waitFor("complete public comparison score", async () => {
      const row = await admin.readItem<{ percentage_rated: string | number }>("municipality_scores", score.id, [
        "percentage_rated",
      ]);
      return Number(row.percentage_rated) === 100 ? row : false;
    });
    await fixture.localteamAdmin.client.updateItem("municipality_scores", score.id, { published: true });
    await create("climate_tools", {
      title: `Public tool ${config.runId}`,
      description: "Public climate tool description",
      category: "Regression",
      link: "https://example.org/tool",
      status: "published",
    });
    const projectImage = await admin.uploadFile<{ id: string }>(
      `${slug}.svg`,
      "image/svg+xml",
      new TextEncoder().encode(
        '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="green"/></svg>',
      ),
      `Public project ${config.runId}`,
    );
    await create("articles", {
      title: `Public project ${config.runId}`,
      slug,
      status: "published",
      abstract: "Public carousel project abstract",
      author: "Public regression",
      municipality_name: fixture.municipalityName,
      image: projectImage.id,
      image_credits: "Public regression image",
      sectors: ["energy"],
      article_text: "Public regression project content",
    });
    await create("organisation_teams", {
      team_key: slug.replace(/-/g, "_"),
      label: `Public team ${config.runId}`,
      category: "project",
      status: "active",
      description:
        '<p><strong>Public team regression description</strong></p><ul><li><a href="/contact">Contact</a></li></ul>',
      email: "public@example.org",
      tasks: [],
      color: "#505050",
    });
    const news = await create("news_items", {
      title: newsTitle,
      slug,
      status: "published",
      is_tour_redirect: false,
      date_published: `${timelineDay}T12:00:00`,
    });
    await create("events", {
      title: `Public timeline event ${config.runId}`,
      slug: `${slug}-timeline`,
      status: "published",
      event_category: "own_public",
      event_type: "other",
      start_date: `${timelineDay}T11:30:00.000Z`,
    });
    const ordinarySeries = await create("event_series", {
      title: `Public ordinary series ${config.runId}`,
      slug: `${slug}-series`,
      status: "published",
      format: "standard",
    });
    await create("events", {
      title: `Published ordinary event ${config.runId}`,
      slug: `${slug}-series-visible`,
      status: "published",
      image: projectImage.id,
      image_credits: "Public regression image",
      series: ordinarySeries.id,
      start_date: `${timelineDay}T12:00:00`,
    });
    await create("events", {
      title: hidden,
      slug: `${slug}-series-draft`,
      status: "draft",
      series: ordinarySeries.id,
      start_date: `${timelineDay}T12:00:00`,
    });
    const draft = await create("news_items", {
      title: hidden,
      slug: `${slug}-draft`,
      status: "draft",
      is_tour_redirect: false,
    });
    const pageRecord = await create("pages", {
      name: `Public blocks ${config.runId}`,
      slug,
      status: "published",
      contents: "",
      menus: ["dock"],
      icon_svg: '<svg viewBox="0 0 24 24" width="142" height="142"><path d="M0 0h24v24z" /></svg>',
    });
    const privatePage = await create("pages", {
      name: `Private page ${config.runId}`,
      slug: `${slug}-private`,
      status: "draft",
      contents: hidden,
    });
    await create("blocks", {
      uuid: randomUUID(),
      entity_type: "pages",
      entity_uuid: privatePage.id,
      field_name: "content",
      bundle: "heading",
      props: { text: hidden },
      options: {},
      status: "published",
    });
    await create("blocks", {
      uuid: randomUUID(),
      entity_type: "pages",
      entity_uuid: pageRecord.id,
      field_name: "content",
      bundle: "heading",
      props: { text: hidden },
      options: {},
      status: "draft",
    });
    await create("pages", {
      name: `Embedded page ${config.runId}`,
      slug: `${slug}-embedded`,
      status: "published",
      contents: "<h1>Embedded public page content</h1>",
    });
    await create("blocks", {
      uuid: randomUUID(),
      entity_type: "news_items",
      entity_uuid: news.id,
      field_name: "content",
      bundle: "heading",
      props: { text: "Scoped public news block" },
      options: {},
      status: "published",
    });
    await create("blocks", {
      uuid: randomUUID(),
      entity_type: "news_items",
      entity_uuid: draft.id,
      field_name: "content",
      bundle: "heading",
      props: { text: hidden },
      options: {},
      status: "published",
    });
    const chartUuid = randomUUID();
    const chartQuery = JSON.stringify({
      collection: "ratings_measures",
      query: { fields: ["id", "rating", "measure_id.sector"], filter: { measure_id: { _eq: measure.id } }, limit: -1 },
    });
    for (const [bundle, props, uuid] of [
      ["directus_page", { pageSlug: `${slug}-embedded` }, randomUUID()],
      ["projects_carousel", { heading: "Public project carousel" }, randomUUID()],
      ["municipality_search_hero", {}, randomUUID()],
      ["vega_chart", { query: chartQuery }, chartUuid],
    ] as const) {
      await create("blocks", {
        uuid,
        entity_type: "pages",
        entity_uuid: pageRecord.id,
        field_name: "content",
        bundle,
        props,
        options: {},
        status: "published",
      });
    }

    const nestedChartUuid = randomUUID();
    await create("blocks", {
      uuid: randomUUID(),
      entity_type: "pages",
      entity_uuid: pageRecord.id,
      field_name: "content",
      bundle: "container",
      props: { blocks: [{ uuid: nestedChartUuid, bundle: "vega_chart", props: { query: chartQuery }, options: {} }] },
      options: {},
      status: "published",
    });

    await runner.step("CMS pages: nested Markdown and coded page overrides", () =>
      assertPageComposition(admin, config, browser),
    );

    await runner.step("Public layout: shared gutters, narrow content and full-width dashboards", async () => {
      await assertResponsivePageLayouts(
        browser,
        config.frontendUrl,
        [
          { path: `/events/series/${slug}-series`, headingMaxWidth: 1280 },
          { path: `/events/${slug}-timeline`, headingMaxWidth: 768 },
          { path: `/news/${slug}`, headingMaxWidth: 768 },
          { path: `/measures/${slug}?v=${slug}` },
          { path: `/${slug}` },
          { path: `/${slug}-embedded`, headingMaxWidth: 768 },
        ],
        {
          parallelThemes: process.env.SLK_TEST_PARALLEL_LAYOUT === "1",
          // A fresh development CMS has no authored homepage.
          homepageHasHeading: false,
        },
      );
    });

    await runner.step("Mobile dock: published CMS menu assignments and icons survive the public DTO", async () => {
      const mobile = await newContext(browser, { viewport: { width: 390, height: 844 } });
      try {
        const page = await mobile.newPage();
        await visitPage(page, `${config.frontendUrl}/tools`, { waitUntil: "domcontentloaded" });
        await waitForHydration(page);
        const link = page.locator(".slk-dock button").filter({ hasText: `Public blocks ${config.runId}` });
        const icon = await link.locator("svg").boundingBox();
        assert(icon && icon.width > 0 && icon.width <= 48, "CMS SVG must render inside its dock icon slot");
        await link.click();
        await page.waitForURL((url) => url.pathname === `/${slug}`);
        await waitFor(
          "active dock route after Nuxt page transition",
          async () => (await link.getAttribute("aria-current")) === "page",
        );
        for (const theme of ["staedteChallemgeTheme", "staedteChallengeDark"]) {
          const colors = await link.evaluate((button, selectedTheme) => {
            document.documentElement.dataset.theme = selectedTheme;
            const foregroundProbe = document.createElement("span");
            foregroundProbe.style.color = "var(--slk-text-strong)";
            document.body.append(foregroundProbe);
            const foreground = getComputedStyle(foregroundProbe).color;
            foregroundProbe.remove();
            const label = button.querySelector(".slk-dock-label")!;
            const painted = button.querySelector("svg [fill]:not([fill='none'])") ?? button.querySelector("svg")!;
            return {
              current: button.getAttribute("aria-current"),
              button: getComputedStyle(button).color,
              label: getComputedStyle(label).color,
              icon: getComputedStyle(painted).fill,
              background: getComputedStyle(button).backgroundColor,
              inactive: getComputedStyle(document.querySelector("#page-drawer-toggle")!).color,
              foreground,
            };
          }, theme);
          assert(colors.current === "page", `${theme}: current dock page is exposed to assistive technology`);
          assert(
            colors.button === "rgb(175, 202, 11)" &&
              colors.label === colors.button &&
              colors.icon === colors.button &&
              colors.background === "rgba(0, 0, 0, 0)",
            `${theme}: active button, CMS SVG and label use brand green without a background tint`,
          );
          assert(colors.inactive === colors.foreground, `${theme}: inactive menu uses the theme foreground`);
          const menu = page.locator("#page-drawer-toggle");
          await menu.click();
          await waitFor("active drawer toggle", async () =>
            (await menu.getAttribute("class"))?.includes("slk-dock-active"),
          );
          const menuColors = await menu.evaluate((button) => ({
            button: getComputedStyle(button).color,
            label: getComputedStyle(button.querySelector(".slk-dock-label")!).color,
            icon: getComputedStyle(button.querySelector("svg")!).fill,
            background: getComputedStyle(button).backgroundColor,
          }));
          assert(
            menuColors.button === colors.button &&
              menuColors.label === colors.button &&
              menuColors.icon === colors.button &&
              menuColors.background === "rgba(0, 0, 0, 0)",
            `${theme}: open menu icon and label use brand green without a background tint`,
          );
          await menu.click();
          await waitFor(
            "inactive drawer toggle",
            async () => !(await menu.getAttribute("class"))?.includes("slk-dock-active"),
          );
        }
      } finally {
        await mobile.close();
      }
    });

    await runner.step("Municipality climate region: private-service DTO and desktop/mobile display", async () => {
      const owned = await fixture.localteamMember.client.readItems<{ climate_region_type: string }>("municipalities", {
        filter: { id: { _eq: fixture.municipality.id } },
        fields: ["climate_region_type"],
      });
      assert(
        owned[0]?.climate_region_type === climateRegion,
        "Localteam members can read their municipality's derived metadata",
      );
      let denied = false;
      try {
        await fixture.localteamMember.client.updateItem("municipalities", fixture.municipality.id, {
          climate_region_type: "Member override",
        });
      } catch (error) {
        denied = error instanceof Error && /failed with 403:/.test(error.message);
      }
      assert(denied, "Localteam members must not overwrite the derived climate-region field");
      const detail = await json(`/api/public/municipalities/${fixture.municipality.slug}?v=${slug}`);
      assert(
        detail.directusData.municipalityScore.municipality.climate_region_type === climateRegion,
        "Checked municipality DTO must retain the climate region",
      );
      for (const width of [1440, 390]) {
        const page = await context.newPage();
        try {
          await page.setViewportSize({ width, height: 1000 });
          await visitPage(page, `${config.frontendUrl}/municipalities/${fixture.municipality.slug}?v=${slug}`, {
            waitUntil: "domcontentloaded",
          });
          await waitForHydration(page);
          const label = page.getByText(climateRegion, { exact: true }).filter({ visible: true });
          await label.waitFor();
          assert(
            await label.evaluate((element) => element.scrollWidth <= element.clientWidth),
            "Climate-region text must wrap inside the information card",
          );
        } finally {
          await page.close();
        }
      }
    });

    await runner.step("Public reads: catalog measures, projections, comparisons and publication gates", async () => {
      assert(
        Array.isArray((await json("/api/public/elections")).elections),
        "Public elections must select actual schema fields",
      );
      const catalogs = await json("/api/public/catalogs");
      for (const catalog of catalogs) {
        const stats = await json(`/api/public/stats/${encodeURIComponent(catalog.name)}`);
        assert(
          stats.catalogVersion.id === catalog.id,
          "Every visible catalog, including dotted version names, must work",
        );
      }
      const localSearch = await json(
        `/api/public/municipalities?search=${encodeURIComponent(fixture.localteamName)}&v=${slug}`,
      );
      assert(
        localSearch.municipalities[0]?.localteam_id === fixture.localteam.id,
        "Published local team names must lead to their municipality",
      );
      const search = await json(
        `/api/public/municipalities?search=${encodeURIComponent(fixture.municipalityName)}&v=${slug}`,
      );
      assert(
        search.municipalities[0]?.ars === "110000000001" &&
          search.municipalities[0]?.localteam_id === fixture.localteam.id,
        "Search DTO must retain ARS identity and localteam detection",
      );
      assert(
        search.municipalities[0]?.scores.some(
          (score: { catalog_version: { name: string } }) => score.catalog_version.name === slug,
        ),
        "Search DTO must retain published catalog metadata for current/older score classification",
      );
      const list = await json(`/api/public/measures?v=${slug}`);
      assert(list.measures.length === 2, "Catalog must include both published measures without drafts");
      assert(
        list.measures.find((row: { id: string }) => row.id === measure.id)?.social_impact === 0 &&
          list.measures.find((row: { measure_id: string }) => row.measure_id === "GB-PUBLIC")?.social_impact === null,
        "Public catalogue must distinguish zero social impact from an unset score",
      );
      assertNotIncludes(JSON.stringify(list), hidden, "Draft measures must remain private");
      const originalMeasure = list.measures.find((row: { id: string }) => row.id === measure.id);
      assert(originalMeasure?.sectorDetails?.slug === "energy", "Original catalogue must retain its migrated sector");
      const next = await json(`/api/public/measures?v=${slug}-second&sector=${slug}-adaptation`);
      assert(
        next.measures.length === 1 &&
          next.measures[0].measure_id === "EN-PUBLIC" &&
          next.measures[0].sectorDetails?.id === newSector.id &&
          next.measures[0].sector === `${slug}-adaptation`,
        "The same measure must resolve its own catalogue's sector ID and public slug",
      );
      assert(
        (await json(`/api/public/measures?v=${slug}&sector=${slug}-adaptation`)).measures.length === 0,
        "A sector from another version must not match this catalogue",
      );

      const detail = await json(`/api/public/measures/${slug}?v=${slug}`);
      assert(
        detail.measure.description_about === "Public regression measure description",
        "Description must survive the public projection",
      );
      assert(detail.versions.length === 2, "Both visible catalog versions must remain available");
      assert(
        detail.measure.impact === 4 && detail.measure.social_impact === 0,
        "Existing climate impact and new social impact must be projected independently",
      );
      const stats = await json(`/api/public/stats/${slug}`);
      assert(
        stats.scores.some((row: { id: string }) => row.id === score.id),
        "Published score must reach statistics/map",
      );
      assert(
        stats.ratings.some((row: { measure_id: string }) => row.measure_id === measure.id),
        "Published approved ratings must reach statistics",
      );
      const ratings = await json(`/api/public/measure-ratings?measureId=${measure.id}`);
      assert(
        ratings.ratings.length === 1 &&
          ratings.ratings[0].localteam_id.municipality_id[0].slug === fixture.municipality.slug &&
          ratings.ratings[0].localteam_id.municipality_id[0].status === "published" &&
          ratings.ratings[0].rating === 0.75,
        "Comparison includes published municipality identity and a numeric rating",
      );
      const chart = await json(`/api/public/chart-data/${chartUuid}`);
      assert(
        chart.length === 1 && Number(chart[0].rating) === 0.75,
        "Published chart executes its stored public query",
      );
      const nestedChart = await json(
        `/api/public/chart-data/${nestedChartUuid}?entityType=pages&entityUuid=${pageRecord.id}`,
      );
      assert(nestedChart.length === 1, "Nested charts must retain their published parent scope");
      await fixture.localteamAdmin.client.updateItem("municipality_scores", score.id, { published: false });
      try {
        const map = await json(`/api/public/map?v=${slug}`);
        const progressMarker = map.scores.find(
          (row: { municipality: { slug: string } }) => row.municipality.slug === fixture.municipality.slug,
        );
        assert(
          progressMarker && !progressMarker.published && progressMarker.score_total === null,
          "The map must retain a progress marker without disclosing unpublished results",
        );
        assert(progressMarker.municipality.ars === "110000000001", "The map must identify the area for joining a team");
        assert(
          (await json(`/api/public/measure-ratings?measureId=${measure.id}`)).ratings.length === 0,
          "Unpublished municipal assessment must not leak through comparisons",
        );
        const history = await json(`/api/public/measure-ratings?measureId=${measure.id}&view=history`);
        assert(
          history.ratings.length === 0 && history.unratedMunicipalities.length === 0,
          "Unpublished municipal assessments must be absent from ratings and history coverage",
        );
        assert(
          (await json(`/api/public/ratings?localteamId=${fixture.localteam.id}&v=${slug}`)).ratings.length === 0,
          "Alternate ratings operation must also require a published score",
        );
        const lookup = await json(
          `/api/public/municipality-by-name?name=${encodeURIComponent(fixture.municipalityName)}`,
        );
        assert(
          !lookup.municipality?.scores.some((row: { catalog_version: string }) => row.catalog_version === catalog.id),
          "Project municipality lookup must not expose unpublished score progress",
        );
        assert(
          (await json(`/api/public/chart-data/${chartUuid}`)).length === 0,
          "Unpublished score must also be excluded from chart data",
        );
      } finally {
        await fixture.localteamAdmin.client.updateItem("municipality_scores", score.id, { published: true });
      }
      const legacyElection = await fetch(`${config.frontendUrl}/elections/${fixture.municipality.slug}`);
      assert(legacyElection.ok, "Legacy election information route must remain available");
      assertIncludes(
        await legacyElection.text(),
        fixture.municipalityName,
        "Legacy election information must retain the selected municipality",
      );
      const area = await json(`/api/public/area-municipalities?slugs=${fixture.municipality.slug}&v=${slug}`);
      assert(
        area.municipalities[0]?.scores[0]?.score_total === "75.00" ||
          Number(area.municipalities[0]?.scores[0]?.score_total) === 75,
        "Area enrichment resolves scores through the municipality relation",
      );
    });

    await runner.step("Public blocks: parent scope, drafts, news isolation and embedded content", async () => {
      for (const path of ["/api/public/blocks", `/api/public/blocks?entityUuid=${news.id}`]) {
        assert((await fetch(`${config.frontendUrl}${path}`)).status === 400, "Unscoped block listing must fail");
      }
      assert(
        (await fetch(`${config.frontendUrl}/api/public/blocks?entityType=news_items&entityUuid=${draft.id}`)).status ===
          404,
        "A published block on a draft parent remains private",
      );
      assert(
        (await fetch(`${config.frontendUrl}/api/public/news/${slug}-draft`)).status === 404,
        "Draft news metadata must remain private",
      );
      const ordinary = await json(`/api/public/event-series/${slug}-series`);
      assert(
        ordinary.events.length === 1 && ordinary.events[0].slug === `${slug}-series-visible`,
        "A public ordinary series includes only its published events",
      );
      assert(
        ordinary.events[0].image?.id === projectImage.id && ordinary.events[0].image.type === "image/svg+xml",
        "Published series events expose a checked card image",
      );
      assertNotIncludes(
        JSON.stringify(ordinary),
        hidden,
        "Draft child metadata must not escape through an event series",
      );
      assert(
        (await fetch(`${config.frontendUrl}/api/public/blocks?entityType=pages&entityUuid=${privatePage.id}`))
          .status === 404,
        "Published blocks on draft pages must remain private",
      );
      const pageBlocks = await json(`/api/public/blocks?entityType=pages&entityUuid=${pageRecord.id}`);
      assertNotIncludes(JSON.stringify(pageBlocks), hidden, "Draft blocks on published pages must remain private");
      const blocks = await json(`/api/public/blocks?entityType=news_items&entityUuid=${news.id}`);
      assert(blocks.blocks.length === 1, "News must receive only its own blocks");
      const response = await fetch(`${config.frontendUrl}/news/${slug}`);
      assert(response.ok, "News detail must render");
      const html = await response.text();
      assertIncludes(html, "Scoped public news block", "Published news block must render on SSR");
      assertNotIncludes(html, hidden, "Unrelated private block must not appear");
      const embedded = await fetch(`${config.frontendUrl}/${slug}`);
      assert(embedded.ok, "CMS block page must render");
      assertIncludes(
        await embedded.text(),
        "Embedded public page content",
        "Directus-page block must include its public HTML on SSR",
      );
    });

    await runner.step("Public news: SSR hydration preserves feed order across browser time zones", async () => {
      for (const timezoneId of ["UTC", "America/Los_Angeles"]) {
        const newsContext = await newContext(browser, { timezoneId });
        try {
          const page = await newsContext.newPage();
          const errors = collectPublicPageErrors(page);
          await visitPage(page, `${config.frontendUrl}/news`, { waitUntil: "domcontentloaded" });
          await waitForHydration(page);
          await page.getByText(newsTitle, { exact: true }).first().waitFor();
          const order = await page
            .locator(`a[href="/news/${slug}"], a[href="/events/${slug}-timeline"]`)
            .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
          assert(
            order.length === 2 && order[0] === `/events/${slug}-timeline`,
            `Event must sort after Berlin noon news in reverse chronology (${timezoneId}): ${order.join(", ")}`,
          );
          assert(errors.length === 0, `News hydration must be consistent in ${timezoneId}: ${errors.join("; ")}`);
        } finally {
          await newsContext.close();
        }
      }
    });

    await runner.step("Public CAPTCHA: native widget solves challenges with signed purpose and expiry", async () => {
      const page = await context.newPage();
      try {
        await visitPage(page, `${config.frontendUrl}/contact`, { waitUntil: "domcontentloaded" });
        await waitForHydration(page);
        const payload = await page.evaluate(async () => {
          await customElements.whenDefined("altcha-widget");
          const widget = document.createElement("altcha-widget") as HTMLElement & { verify(): Promise<void> };
          widget.setAttribute("challenge", "/api/altcha?purpose=contact");
          const verified = new Promise<string>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("Native CAPTCHA verification timeout")), 15000);
            widget.addEventListener("statechange", (event) => {
              const { state, payload } = (event as CustomEvent<{ state: string; payload: string }>).detail;
              if (state === "verified") {
                clearTimeout(timer);
                resolve(payload);
              }
              if (state === "error") {
                clearTimeout(timer);
                reject(new Error("Native CAPTCHA verification failed"));
              }
            });
          });
          await new Promise<void>((resolve) => {
            widget.addEventListener("load", () => resolve(), { once: true });
            document.body.append(widget);
          });
          void widget.verify();
          try {
            return await verified;
          } finally {
            widget.remove();
          }
        });
        const proof = JSON.parse(Buffer.from(payload, "base64").toString()) as { algorithm: string; salt: string };
        assert(proof.algorithm === "SHA-256", "Native widget must retain the supported algorithm");
        const metadata = new URLSearchParams(proof.salt.split("?")[1]);
        assert(metadata.get("purpose") === "contact", "Native widget must retain cryptographically signed purpose");
        assert(
          Number(metadata.get("expires")) > Date.now(),
          "Native widget must retain cryptographically signed expiry",
        );
      } finally {
        await page.close();
      }
    });

    await runner.step("Campaign: workshop chapters, map selection and protected enquiry", () =>
      assertCampaign(context, config.frontendUrl, admin),
    );

    await runner.step(
      "Public forms: nested saved definition submits with signed proofs and trusted routing",
      async () => {
        const formUuid = randomUUID();
        const formPage = await create("pages", {
          name: `Form ${config.runId}`,
          slug: `${slug}-form`,
          status: "published",
          contents: "",
        });
        await create("blocks", {
          uuid: randomUUID(),
          entity_type: "pages",
          entity_uuid: formPage.id,
          field_name: "content",
          bundle: "container",
          status: "published",
          options: {},
          props: {
            blocks: [
              {
                uuid: formUuid,
                bundle: "form",
                options: { notificationEmail: "form-security@example.invalid", sendCopy: false },
                props: {
                  title: "Saved test form",
                  successMessage: "Saved response accepted",
                  fields: [
                    {
                      uuid: randomUUID(),
                      bundle: "form_field",
                      options: { fieldName: "message", fieldType: "textarea", required: true },
                      props: { label: [{ uuid: randomUUID(), bundle: "form_label", props: { text: "Message" } }] },
                    },
                  ],
                },
              },
            ],
          },
        });
        const page = await context.newPage();
        let responseId: string | number | undefined;
        try {
          await visitPage(page, `${config.frontendUrl}/${slug}-form`, { waitUntil: "domcontentloaded" });
          await waitForHydration(page);
          await page.locator('[name="message"]').fill("<b>Stored as submitted</b>");
          await solveMathChallenge(page);
          await solveNativeAltcha(page);
          const submitted = page.waitForResponse(
            (response) =>
              response.url().endsWith("/api/submit-form-response") && response.request().method() === "POST",
          );
          await page.locator('.blokkli-block-form button[type="submit"]').click();
          const response = await submitted;
          assert(response.ok(), `Nested form submit must succeed, HTTP ${response.status()}: ${await response.text()}`);
          responseId = (await response.json()).id;
          await page.getByText("Saved response accepted").waitFor();
          const stored = await admin.readItem<{
            notification_email: string;
            send_copy: boolean;
            response_summary: string;
          }>("form_responses", responseId!, ["notification_email", "send_copy", "response_summary"]);
          assert(
            stored.notification_email === "form-security@example.invalid" && stored.send_copy === false,
            "Saved recipient and copy policy must be used",
          );
          assertIncludes(
            stored.response_summary,
            "<b>Stored as submitted</b>",
            "Email escaping must not corrupt stored text",
          );
        } finally {
          if (responseId) await admin.deleteItem("form_responses", responseId);
          await page.close();
        }
      },
    );

    await runner.step(
      "Public navigation: measures, catalog switching, sector filters and detail hydration",
      async () => {
        const page = await context.newPage();
        const errors = collectPublicPageErrors(page);
        await visitPage(page, `${config.frontendUrl}/tools`, { waitUntil: "domcontentloaded" });
        await waitForHydration(page);
        await page.getByText(`Public tool ${config.runId}`, { exact: true }).first().waitFor();
        assertIncludes(
          await page.locator("body").innerText(),
          `Public tool ${config.runId}`,
          "Tool list must render published CMS tools",
        );
        await page.evaluate(() => {
          (window as unknown as Record<string, unknown>).publicNavigationMarker = true;
        });
        await page.locator('a[href="/measures"]').first().click();
        await page.waitForURL((url) => url.pathname === "/measures" && Boolean(url.searchParams.get("v")));
        await waitForHydration(page);
        assert(
          await page.locator('main [role="radio"][data-value="cards"]').isChecked(),
          "The measure catalogue must open in card view",
        );
        const catalogueTitleSize = await page.locator("main h1").evaluate((title) => getComputedStyle(title).fontSize);
        await page.evaluate(() => {
          (window as unknown as Record<string, unknown>).publicNavigationMarker = true;
        });
        // Use the real catalogue with two isolated photo IDs. One succeeds
        // after a burst limit, the other stays unavailable.
        const recover = randomUUID();
        const unavailable = randomUUID();
        const attempts = new Map<string, number>();
        await page.route(
          (url) => url.pathname === "/api/public/measures" && url.searchParams.get("v") === slug,
          async (route) => {
            const response = await route.fetch();
            const data = await response.json();
            for (const row of data.measures) row.image = row.id === measure.id ? recover : unavailable;
            await route.fulfill({ response, json: data });
          },
          { times: 1 },
        );
        for (const asset of [recover, unavailable]) {
          await page.route(`**/assets/${asset}?*`, (route) => {
            const count = (attempts.get(asset) ?? 0) + 1;
            attempts.set(asset, count);
            return route.fulfill(
              count === 1 || asset === unavailable
                ? { status: 429, body: "" }
                : {
                    contentType: "image/svg+xml",
                    body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="160"/>',
                  },
            );
          });
        }
        await page.locator(`a[href="/measures?v=${slug}"]`).first().click();
        await page.waitForURL((url) => url.searchParams.get("v") === slug);
        await page.getByText(firstTitle, { exact: true }).first().waitFor();
        await page.getByText(secondTitle, { exact: true }).first().waitFor();
        const firstCard = page.locator(`a.card[href^="/measures/${slug}?"]`).first();
        const secondCard = page.locator(`a.card[href^="/measures/${slug}-buildings?"]`).first();
        await firstCard.scrollIntoViewIfNeeded();
        await waitFor("retrying a throttled catalogue photo", async () =>
          firstCard
            .locator('img[width="400"]')
            .evaluateAll((images) => images.some((image) => (image as HTMLImageElement).naturalWidth === 400)),
        );
        await secondCard.scrollIntoViewIfNeeded();
        await waitFor(
          "sector fallback after a failed retry",
          async () => attempts.get(unavailable) === 2 && !(await secondCard.locator('img[width="400"]').count()),
        );
        assert(attempts.get(recover) === 2, "A throttled photo recovers on one retry");
        // A clean development database need not contain the production v1.0
        // catalogue. Supply its two stable identifiers on the disposable CMS
        // entry, leaving the palette, metrics and criteria from the public API.
        await page.route(
          (url) => url.pathname === "/api/public/measures" && url.searchParams.get("v") === "v1.0",
          async (route) => {
            const catalogue = await json(`/api/public/measures?v=${slug}`);
            const entry = catalogue.measures.find((row: { id: string }) => row.id === measure.id);
            await route.fulfill({
              json: {
                catalogVersion: { ...catalogue.catalogVersion, name: "v1.0" },
                measures: [{ ...entry, measure_id: "EN_03" }],
              },
            });
          },
          { times: 1 },
        );
        const practiceToggle = page.locator('button[aria-controls="rating-practice"]');
        await practiceToggle.click();
        await page.locator('button[aria-controls="rating-practice"][aria-expanded="true"]').waitFor();
        const practice = page.getByTestId("practice");
        await practice.getByRole("link", { name: `EN_03 · ${firstTitle} (v1.0)` }).waitFor();
        await practice.locator("#section-criteria").getByText("First criterion").waitFor();
        await practice.getByText("Public regression verification").waitFor();
        await practice.locator("#section-feasibility figure").nth(3).waitFor();
        const answer = (question: string, value: boolean) =>
          practice
            .locator(`[data-question="${question}"]`)
            .getByRole("radio")
            .nth(value ? 0 : 1);
        const check = practice.getByRole("button", { name: "Antwort prüfen" });
        await answer("own", true).check();
        await check.click();
        assertIncludes(
          await practice.getByRole("status").innerText(),
          "Wer organisiert",
          "Premature credit gets a hint",
        );
        await practice.getByRole("button", { name: "Noch einmal üben" }).click();
        assert(!(await answer("own", true).isChecked()), "Replay is available after a hint");
        assert(await check.isDisabled(), "Replay requires a fresh answer");
        await answer("own", false).check();
        await answer("promote", false).check();
        await answer("link", true).check();
        await check.click();
        assertIncludes(await practice.getByRole("status").innerText(), "Kosten", "Missing subsidy gets a hint");
        await answer("promote", true).check();
        assert(await check.isDisabled(), "Changing an answer clears the previous path");
        await answer("subsidy", true).check();
        assertIncludes(await practice.getByRole("status").innerText(), "75 %", "Subsidised advice earns light green");
        await check.click();
        await practice.getByRole("heading", { name: /Geschafft/ }).waitFor();
        await practice.getByRole("button", { name: "Noch einmal üben" }).click();
        assert(!(await answer("own", false).isChecked()), "Replay clears practice answers");
        await practiceToggle.click();
        await page
          .locator("button")
          .filter({ has: page.locator(energyIconSelector) })
          .click();
        await page
          .waitForURL((url) => url.searchParams.get("sector") === "energy")
          .catch((error) => {
            throw new Error(`${error.message}; browser errors: ${errors.join("; ")}`);
          });
        await page.getByText(firstTitle, { exact: true }).first().waitFor();
        assert(
          (await page.getByText(secondTitle, { exact: true }).count()) === 0,
          "Sector filtering must hide other sectors",
        );
        const comparisonReads: string[] = [];
        page.on("request", (request) => {
          const url = new URL(request.url());
          if (url.pathname === "/api/public/measure-ratings" || url.pathname.startsWith("/api/public/stats/"))
            comparisonReads.push(url.searchParams.get("measureId") ?? url.pathname);
        });
        await page.locator(`a[href^="/measures/${slug}?"]`).first().click();
        await page.getByRole("heading", { name: firstTitle, exact: true }).waitFor();
        const measureTitle = page.locator("main h1");
        assert(
          (await measureTitle.evaluate((title) => getComputedStyle(title).fontSize)) === catalogueTitleSize,
          "The measure title must match the catalogue heading size",
        );
        const indicators = page.locator("#section-feasibility figure");
        const socialImpact = page.getByRole("meter", { name: "Soziale Wirkung", exact: true });
        assert((await socialImpact.getAttribute("aria-valuenow")) === "0", "Social impact must show zero");
        assert(
          (await page.getByRole("meter", { name: "Klimawirkung", exact: true }).getAttribute("aria-valuenow")) === "4",
          "Climate impact must show the existing score",
        );
        assert(
          (await indicators.count()) === 4 &&
            (await indicators.evaluateAll(
              (elements) => new Set(elements.map((element) => element.getBoundingClientRect().top)).size,
            )) === 1,
          "Four indicators must share one row on desktop",
        );
        assert(
          (await page
            .locator("#section-criteria .prose")
            .evaluate((element) => getComputedStyle(element).whiteSpace)) === "normal",
          "HTML criterion lists must not preserve source indentation as blank lines",
        );
        await page.getByText("Public regression measure description", { exact: false }).first().waitFor();
        const ratingBar = page.locator("#section-ratings button:not([disabled])");
        assert((await ratingBar.count()) === 1, "The published numeric rating must populate exactly one bar");
        assertIncludes(await ratingBar.innerText(), "1", "The rating bar must count the published municipality");
        await ratingBar.click();
        await page
          .locator(
            `#section-ratings a[href="/municipalities/${fixture.municipality.slug}?v=${slug}#measure-EN-PUBLIC"]`,
          )
          .waitFor();
        await page.locator("#section-history svg rect").first().click();
        await page
          .locator(
            `#section-history a[href="/municipalities/${fixture.municipality.slug}?v=${slug}#measure-EN-PUBLIC"]`,
          )
          .waitFor();
        assert(
          comparisonReads.length === 2 &&
            comparisonReads.includes(String(measure.id)) &&
            comparisonReads.includes(String(secondVersion.id)),
          "The rating bar and history must request each measure version once without loading full statistics",
        );
        await page.locator(`a[href*="v=${slug}-second"]`).first().click();
        await page.getByRole("heading", { name: `Second version ${config.runId}`, exact: true }).waitFor();
        assert(
          (await socialImpact.getAttribute("aria-valuenow")) === "5",
          "The social impact score follows the catalogue version",
        );
        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
        await page.locator('html[data-theme="staedteChallengeDark"]').waitFor({ state: "attached" });
        assert(
          await measureTitle.evaluate(
            (title) => getComputedStyle(title).fontSize === "36px" && title.scrollWidth <= title.clientWidth,
          ),
          "The narrow measure title must use the mobile heading size and wrap within its column",
        );
        assert(
          (await indicators.evaluateAll(
            (elements) => new Set(elements.map((element) => element.getBoundingClientRect().top)).size,
          )) === 2,
          "Four indicators must wrap to two rows on a narrow screen",
        );
        await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
        await page.setViewportSize({ width: 1440, height: 1000 });
        // Interrupt chart/detail work with rapid navigation to exercise unmount cleanup.
        await clientNavigate(page, `/stats?v=${slug}`);
        await clientNavigate(page, `/measures/${slug}?v=${slug}`);
        await page.getByRole("heading", { name: firstTitle, exact: true }).waitFor();
        assert(errors.length === 0, `Catalog navigation must not throw browser errors: ${errors.join("; ")}`);
        await page.close();
      },
    );

    await runner.step(
      "Public UI: municipality hero, sidebar history, themed toggles and statistics deep links",
      async () => {
        await admin.updateItem("municipalities", fixture.municipality.id, { population: 50000 });
        const detail = await json(`/api/public/municipalities/${fixture.municipality.slug}?v=${slug}`);
        const municipality = detail.directusData.municipalityScore.municipality;
        assert(
          municipality.size_class === "medium_city" && municipality.municipality_type === "big_city",
          "The detail API derives size from population independently of the legacy type",
        );
        const ssr = await fetch(`${config.frontendUrl}/municipalities/${fixture.municipality.slug}?v=${slug}`, {
          headers: { "Accept-Language": "de-DE" },
        });
        const html = await ssr.text();
        assert(
          /data-testid="municipality-size"[^>]*>Mittelstadt<\/span>/.test(html),
          "SSR must show the population-based size",
        );
        assert(
          /data-testid="municipality-population"[^>]*>50\.000<\/span>/.test(html),
          "SSR must format the population using the page locale",
        );
        const page = await context.newPage();
        const errors = collectPublicPageErrors(page);
        try {
          await visitPage(
            page,
            `${config.frontendUrl}/municipalities/${fixture.municipality.slug}?v=${slug}#sector-energy`,
            {
              waitUntil: "domcontentloaded",
            },
          );
          await waitForHydration(page);
          await page.getByRole("heading", { level: 1, name: fixture.municipalityName, exact: true }).waitFor();
          await assertMunicipalityDetailLayout(page);
          await page.emulateMedia({ colorScheme: "dark" });
          await page.locator('html[data-theme="staedteChallengeDark"]').waitFor({ state: "attached" });
          const ring = page.locator(".slk-polar-ring:visible");
          // Both fixture sectors score 75%. Grey divider lines alone are not a rendered score.
          const polarCanvas = page.getByTestId("municipality-polar-chart").locator("canvas:visible");
          await waitFor("the polar chart paints the fixture's lime score", () =>
            polarCanvas.evaluate((element) => {
              const canvas = element as HTMLCanvasElement;
              const context = canvas.getContext("2d");
              if (!context || !canvas.width || !canvas.height) return false;
              const offset = Math.min(canvas.width, canvas.height) / 4;
              return [-offset, offset].every((dx) => {
                const [r, g, b] = context.getImageData(canvas.width / 2 + dx, canvas.height / 2, 1, 1).data;
                return r === 175 && g === 202 && b === 11;
              });
            }),
          );
          await ring.locator(`mask image[href$="/assets/${energySector.icon_dark}"]:not([crossorigin])`).waitFor({
            state: "attached",
          });
          const chartToggle = page.locator('.canonical-toggle-group:visible [data-value="polar"][aria-checked="true"]');
          assert(
            await chartToggle.evaluate((button) => {
              const style = getComputedStyle(button);
              const label = button.querySelector("span") ?? button;
              return (
                style.backgroundColor === "rgb(175, 202, 11)" && getComputedStyle(label).color === "rgb(16, 24, 32)"
              );
            }),
            "The active chart label must retain the dark foreground on lime inside an article",
          );
          await page.emulateMedia({ colorScheme: "light" });
          assert(
            (await page.getByTestId("municipality-population").filter({ visible: true }).innerText()) === "50.000",
            "Hydrated population must match SSR",
          );
          const facts = page.getByTestId("municipality-facts").filter({ visible: true });
          assert(
            (await facts.getByTestId("municipality-size").innerText()) === "Mittelstadt" &&
              (await facts.getByText("Stadttyp", { exact: true }).count()) === 1 &&
              (await facts.getByText("Großstadt", { exact: true }).count()) === 0,
            "The hydrated facts card must show only the population-based city type",
          );
          const hero = page.locator("header").filter({ has: page.locator("h1") });
          assert(
            (await hero.locator("nav, a.canonical-button").count()) === 0,
            "The hero has no extra navigation buttons",
          );
          const actions = page.getByTestId("municipality-sidebar-actions").filter({ visible: true });
          assert(
            (await actions.locator('a[href*="/municipalities/updates"]').count()) === 1,
            "History belongs with the sidebar actions",
          );
          assert(
            (await actions.locator('a[href="/data"], a[href^="/data/"]').count()) === 1,
            "Statistics remains in the sidebar",
          );
          assert((await actions.locator('a[href^="/elections/"]').count()) === 1, "Elections remains in the sidebar");
          const sector = page.locator('[name="sector-energy"]:visible').first();
          assert(
            await sector.locator('input[type="checkbox"]').first().isChecked(),
            "Sector hashes must open the matching accordion",
          );
          const comparison = (url: URL) =>
            url.pathname === "/api/public/measure-ratings" && url.searchParams.get("measureId") === String(measure.id);
          let reads = 0;
          await page.route(comparison, (route) => {
            reads++;
            return reads === 1 ? route.abort("failed") : route.fulfill({ json: { ratings: [] } });
          });
          const item = sector.locator('[name="measure-EN-PUBLIC"]');
          const open = item.locator(':scope > input[type="checkbox"]');
          await open.check();
          const retry = item.getByRole("alert").getByRole("button", { name: "Erneut versuchen" });
          await retry.waitFor();
          const empty = item.getByText("Keine besseren Beispiele gefunden.", { exact: true });
          assert((await empty.count()) === 0, "A failed comparison is distinct from an empty result");
          await open.uncheck();
          await retry.waitFor({ state: "hidden" });
          await open.check();
          await retry.press("Enter");
          await empty.waitFor();
          await open.uncheck();
          await empty.waitFor({ state: "hidden" });
          await open.check();
          await empty.waitFor();
          assert(reads === 2, "A failed comparison needs a single retry and a successful result survives reopening");
          await page.unroute(comparison);
          await visitPage(page, `${config.frontendUrl}/stats?v=${slug}`, { waitUntil: "domcontentloaded" });
          await waitForHydration(page);
          const toggle = page.locator('.canonical-toggle-group[data-roundedness="medium"]').first();
          await toggle.getByRole("radio").last().click();
          await page
            .locator("button:visible")
            .filter({ has: page.locator(energyIconSelector) })
            .last()
            .click();
          await page.getByText(firstTitle, { exact: false }).filter({ visible: true }).first().click();
          const target = page
            .locator(`a[href="/municipalities/${fixture.municipality.slug}?v=${slug}#measure-EN-PUBLIC"]`)
            .first();
          await target.waitFor();
          await target.click();
          await page.waitForURL((url) => url.hash === "#measure-EN-PUBLIC" && url.searchParams.get("v") === slug);
          await page.locator('[name="measure-EN-PUBLIC"]:visible').first().waitFor();
          assert(errors.length === 0, `Municipality navigation must hydrate without errors: ${errors.join("; ")}`);
        } finally {
          await page.close();
        }
      },
    );

    await runner.step("Public UI: switching to an unscored catalogue clears the social filter and sort", async () => {
      const page = await context.newPage();
      try {
        await page.setViewportSize({ width: 375, height: 812 });
        await visitPage(page, `${config.frontendUrl}/measures?v=${slug}-second`, { waitUntil: "domcontentloaded" });
        await waitForHydration(page);
        const toggle = page.locator('button[aria-controls="catalogue-filters"]');
        await toggle.press("Enter");
        assert((await toggle.getAttribute("aria-expanded")) === "true", "The mobile controls open from the keyboard");
        const controls = page.locator("#catalogue-filters");
        assert(
          await controls.evaluate((panel) => panel.scrollWidth <= panel.clientWidth),
          "Long catalogue and sector names wrap inside the mobile filter panel",
        );
        const filter = page.getByRole("button", { name: "Hohe soziale Wirkung", exact: true });
        const sort = page.getByRole("button", { name: "↑ Soziale Wirkung", exact: true });
        await filter.click();
        await sort.click();
        assert((await filter.getAttribute("aria-pressed")) === "true", "The social filter is active");
        assert((await sort.getAttribute("aria-pressed")) === "true", "The social sort is active");
        await page.getByText(`Second version ${config.runId}`, { exact: true }).first().waitFor();
        await page.locator(`a[href="/measures?v=${slug}-unscored"]`).first().click();
        await page.getByText(unscoredTitle, { exact: true }).first().waitFor();
        assert((await filter.count()) === 0 && (await sort.count()) === 0, "Unscored catalogues hide both controls");
        await page.locator("button.slk-filter-pill--active").filter({ hasText: "Nach ID" }).waitFor();
        await page.locator(`a[href="/measures?v=${slug}"]`).first().click();
        await page.getByText(firstTitle, { exact: true }).first().waitFor();
        await page.getByText(secondTitle, { exact: true }).first().waitFor();
        assert((await filter.getAttribute("aria-pressed")) === "false", "Zero is a score and the filter stays cleared");
        assert((await sort.getAttribute("aria-pressed")) === "false", "The previous social sort stays cleared");
      } finally {
        await page.close();
      }
    });

    await runner.step("Public UI: PDF opens the full selected catalogue from a filtered view", async () => {
      const page = await context.newPage();
      try {
        await visitPage(page, `${config.frontendUrl}/measures?v=${slug}-second`, { waitUntil: "domcontentloaded" });
        await waitForHydration(page);
        await page.locator(`a[href="/measures?v=${slug}"]`).first().click();
        await page.getByText(firstTitle, { exact: true }).first().waitFor();
        await page
          .locator("button")
          .filter({ has: page.locator(energyIconSelector) })
          .click();
        await page.waitForURL((url) => url.searchParams.get("sector") === "energy");
        const direct = await page.request.post(`${config.backendUrl}/pdf-service/measure-catalog/${catalog.id}`);
        assert([401, 403].includes(direct.status()), "Anonymous users cannot bypass the website PDF rate limit");
        const form = page.locator('form[action="/api/pdf/measure-catalog"]');
        const button = form.getByRole("button");
        assertIncludes(await button.innerText(), slug, "The PDF action identifies the selected version");
        const [response, viewer] = await Promise.all([
          context.waitForEvent("response", {
            predicate: (response) =>
              new URL(response.url()).pathname === "/api/pdf/measure-catalog" && response.request().method() === "GET",
          }),
          context.waitForEvent("page"),
          button.press("Enter"),
        ]);
        await viewer.close();
        const options = new URL(response.url()).searchParams;
        assert(
          options.size === 1 && options.get("catalogId") === catalog.id,
          "Only the selected catalogue may be submitted",
        );
        const reopened = await page.request.get(response.url());
        assert(
          reopened.ok() && (await reopened.body()).subarray(0, 5).toString() === "%PDF-",
          "Copied catalogue URLs must work without the form",
        );
        assert(
          reopened.headers()["content-disposition"] === response.headers()["content-disposition"],
          "Reload preserves the selected catalogue",
        );
        assert(
          response.request().isNavigationRequest() && response.ok(),
          `Expected a native PDF, got ${response.status()}`,
        );
        assertIncludes(response.headers()["content-type"] ?? "", "application/pdf", "Catalogue PDF type");
        assertIncludes(
          response.headers()["content-disposition"] ?? "",
          `inline; filename="StadtLandKlima-Massnahmenkatalog_${slug}.pdf"`,
          "Catalogue PDF filename",
        );
        assert(Number(response.headers()["content-length"]) > 1000, "Catalogue PDF has content");
      } finally {
        await page.close();
      }
    });

    await runner.step("Public UI: locked municipality shows facts and projects without rating controls", async () => {
      // The first catalogue is fully published. Its results must not appear on the second.
      const path = `/municipalities/${fixture.municipality.slug}?v=${slug}-second`;
      const detail = await json(`/api/public${path}`);
      assert(Object.keys(detail.directusData).length === 0, "Locked responses must omit scores, ratings and sectors");
      const page = await context.newPage();
      try {
        await visitPage(page, config.frontendUrl + path, { waitUntil: "domcontentloaded" });
        await waitForHydration(page);
        for (const width of [1440, 390]) {
          await page.setViewportSize({ width, height: 900 });
          const locked = page.getByTestId("municipality-locked-assessment");
          await locked.locator(`a[href="/measures?v=${slug}-second"]`).waitFor();
          await page.locator("article h1").filter({ hasText: fixture.municipalityName }).waitFor();
          await page.getByTestId("municipality-facts").getByText(climateRegion, { exact: true }).waitFor();
          await page.getByTestId("municipality-population").filter({ hasText: "50.000" }).waitFor();
          const projectTitle = page.locator(`article a[href="/projects/${slug}"] h2`);
          await projectTitle.waitFor();
          assert(
            await projectTitle.evaluate((heading) => {
              const card = heading.closest(".card")?.getBoundingClientRect();
              const title = heading.getBoundingClientRect();
              return card && title.bottom <= card.bottom && title.right <= card.right;
            }),
            "The linked project title must fit inside the project card",
          );
          const actions = page.getByTestId("municipality-sidebar-actions");
          await actions.locator('a[href="/data/110000000001"]').waitFor();
          await actions.locator(`a[href="/elections/${fixture.municipality.slug}"]`).waitFor();
          const assessment = page
            .locator("article")
            .locator(
              [
                '[name^="sector-"]',
                '[name^="measure-"]',
                "canvas",
                "form",
                '[data-testid="municipality-polar-chart"]',
                '[data-testid="municipality-assessment-summary"]',
                '[data-testid="rating-changes"]',
                'a[href^="/municipalities/updates"]',
              ].join(","),
            );
          assert((await assessment.count()) === 0, "Locked profile must omit assessment markup at every width");
        }
        await page.getByTestId("municipality-locked-assessment").getByRole("link").click();
        await page.waitForURL((url) => url.pathname === "/measures" && url.searchParams.get("v") === `${slug}-second`);
        await page.getByText(`Second version ${config.runId}`, { exact: true }).first().waitFor();
        const form = page.locator('form[action="/api/pdf/measure-catalog"]');
        assert(
          (await form.locator('[name="catalogId"]').inputValue()) === secondCatalog.id,
          "The public catalogue link must preserve the locked profile's version",
        );
      } finally {
        await page.close();
      }
    });

    await runner.step("Public UI: only eligible unrated areas show a city type", async () => {
      const page = await context.newPage();
      try {
        await visitPage(page, `${config.frontendUrl}/tools`, { waitUntil: "domcontentloaded" });
        await waitForHydration(page);
        await page.evaluate(() => {
          (window as unknown as Record<string, unknown>).publicNavigationMarker = true;
        });
        await page.route("**/bordering-municipalities/", (route) =>
          route.fulfill({ json: { bordering_municipalities: [] } }),
        );
        const areas = [
          { prefix: "Landkreis", level: 4, is_reasonable_for_municipal_rating: false, size: null },
          { prefix: "Bundesland", level: 2, size: null },
          { prefix: "Stadtstaat", level: 2, is_reasonable_for_municipal_rating: true, size: "Großstadt" },
          { prefix: "Gemeinde", level: 6, isReasonableForMunicipalRating: true, size: "Großstadt" },
        ];
        for (const [index, { size, ...area }] of areas.entries()) {
          const areaSlug = `${slug}-area-${index}`;
          await page.route(
            (url) => url.pathname === "/api/area-by-slug" && url.searchParams.get("slug") === areaSlug,
            (route) =>
              route.fulfill({ json: { ...area, name: areaSlug, ars: `09999999999${index}`, population: 150000 } }),
          );
          await clientNavigate(page, `/municipalities/${areaSlug}?v=${slug}`);
          const facts = page.getByTestId("municipality-facts");
          await facts.getByText(area.prefix, { exact: true }).waitFor();
          assert(
            (await facts.getByTestId("municipality-population").innerText()) === "150.000",
            `Population must remain visible for ${area.prefix}`,
          );
          const cityType = facts.getByTestId("municipality-size");
          assert(
            size ? (await cityType.innerText()) === size : (await cityType.count()) === 0,
            `Unexpected city type for ${area.prefix}`,
          );
        }
      } finally {
        await page.close();
      }
    });

    await runner.step("Organisation: retry loads a large team index and follows the requested team link", async () => {
      const page = await context.newPage();
      try {
        const [team] = await json("/api/public/organisation-teams");
        assert(team, "At least one CMS team is required");
        let unavailable = true;
        await page.route(
          (url) => url.pathname === "/api/public/organisation-teams",
          (route) =>
            unavailable
              ? route.fulfill({ status: 503, json: { statusCode: 503 } })
              : route.fulfill({
                  json: Array.from({ length: 205 }, (_, i) => ({
                    ...team,
                    category: "local",
                    team_key: `custom_${i}`,
                    label: `Group ${i}`,
                  })),
                }),
        );
        await visitPage(page, `${config.frontendUrl}/tools`, { waitUntil: "domcontentloaded" });
        await waitForHydration(page);
        await page.evaluate(() => {
          (window as unknown as Record<string, unknown>).publicNavigationMarker = true;
        });
        await clientNavigate(page, "/organisation#team-custom_204");
        const retry = page.locator('[role="alert"] button');
        await retry.waitFor();
        unavailable = false;
        await retry.click();
        await page.locator("#team-detail-panel h2").filter({ hasText: "Group 204" }).waitFor();
        assert(
          (await page.locator(".org-diagram-column nav li button:visible").count()) === 205,
          "All teams must remain reachable through the list",
        );
        assert((await retry.count()) === 0, "Retry must clear the error");
      } finally {
        await page.close();
      }
    });

    await runner.step("Public navigation: map, statistics, organisation, news and CMS blocks", async () => {
      const page = await context.newPage();
      const errors = collectPublicPageErrors(page);
      const browserCmsReads: string[] = [];
      page.on("request", (request) => {
        if (/\/items\//.test(request.url())) browserCmsReads.push(request.url());
      });
      const teams = await json("/api/public/organisation-teams");
      const fixtureTeam = teams.find((team: { team_key: string }) => team.team_key === slug.replace(/-/g, "_"));
      assert(fixtureTeam, "Organisation teams endpoint must return CMS teams");
      assert(
        fixtureTeam.category === "project" && fixtureTeam.status === "active",
        "Organisation teams must expose their category and status",
      );
      assert(
        Array.isArray(fixtureTeam.member_ids) && Array.isArray(fixtureTeam.jobs),
        "Organisation teams must expose checked member and job references",
      );
      // Exercise mounted CMS team labels/tasks/jobs without overwriting a shared real team.
      await page.route(
        (url) => url.pathname === "/api/public/organisation-teams",
        (route) =>
          route.fulfill({
            json: [
              ...teams.filter((team: { team_key: string }) => team.team_key !== fixtureTeam.team_key).slice(0, 23),
              {
                ...fixtureTeam,
                accepts_jobs: true,
                email: "public@example.org",
                tasks: ["Public team regression task"],
                head: { id: "public-leader", first_name: "Public", last_name: "Leader", avatar: null },
                deputy: { id: "public-deputy", first_name: "Public", last_name: "Deputy", avatar: null },
                contacts: [{ type: "phone", value: "+49 (30) 123-456", label: "Office" }],
                member_ids: [],
                jobs: [{ slug: "public-regression-job", role_title: "Public regression job", type: "volunteer" }],
              },
            ],
          }),
      );
      await visitPage(page, `${config.frontendUrl}/tools`, { waitUntil: "domcontentloaded" });
      await waitForHydration(page);
      await page.evaluate(() => {
        (window as unknown as Record<string, unknown>).publicNavigationMarker = true;
      });
      await clientNavigate(page, "/organisation");
      const section = page.locator(
        `[data-testid="organisation-flower"] svg [role="button"][aria-label="Public team ${config.runId}"]`,
      );
      await section.waitFor();
      assert(
        (await page.locator('[data-testid="organisation-flower"] svg [role="button"]').count()) >= 5,
        "The organisation flower must render category and team sections",
      );
      await section.focus();
      await page.keyboard.press("Enter");
      assert((await section.getAttribute("aria-pressed")) === "true", "Keyboard selection must mark the section");
      // The diagram is one tab stop; arrow keys move focus between sections and Down leads inward.
      await page.keyboard.press("ArrowDown");
      assert(
        (await page.evaluate(() => document.activeElement?.id ?? "")).startsWith("org-section-category-"),
        "ArrowDown must move focus from a Team to its category",
      );
      await page.keyboard.press("ArrowUp");
      assert(
        (await page.evaluate(() => document.activeElement?.id ?? "")).startsWith("org-section-team-"),
        "ArrowUp must move focus back out to a Team",
      );
      assert(
        (await page.locator('[data-testid="organisation-flower"] svg [tabindex="0"]').count()) === 1,
        "The diagram must keep a single tab stop",
      );
      await page.locator("#team-detail-panel").getByText(`Public team ${config.runId}`, { exact: true }).waitFor();
      await page.locator("#team-detail-panel").getByText("Public team regression task", { exact: true }).waitFor();
      await page
        .locator("#team-detail-panel strong")
        .filter({ hasText: "Public team regression description" })
        .waitFor();
      await page.locator('#team-detail-panel .prose li a[href="/contact"]').waitFor();
      await page
        .locator('[data-testid="organisation-team-jobs"] a[href="/jobs/public-regression-job"]')
        .getByText("Public regression job")
        .waitFor();
      const leadership = page.locator("#team-detail-panel .org-leadership-row");
      await leadership.getByRole("button", { name: "Public Leader" }).waitFor();
      await leadership.getByRole("button", { name: "Public Deputy" }).waitFor();
      assert(
        (await page.locator('#team-detail-panel a[href="mailto:public@example.org"] svg').count()) === 1,
        "Team email must have an icon",
      );
      assert(
        (await page.locator('#team-detail-panel a[href="tel:+4930123456"] svg').count()) === 1,
        "Custom telephone must have an icon and normalized dial link",
      );
      await leadership.getByRole("button", { name: "Public Leader" }).click();
      await page.locator("#member-public-leader.member-highlight").waitFor();
      // Lokalteams have no Team panel; their category offers founding, joining, the map and search.
      await page.locator('[data-testid="organisation-flower"] svg [role="button"][aria-label="Lokalteams"]').click();
      const viewport = page.viewportSize();
      if (viewport) {
        await page.setViewportSize({ width: 390, height: 844 });
        const teamSections = page.locator(".org-flower-section--team");
        assert(
          (await teamSections.locator(".org-flower-team-label text:visible").count()) === (await teamSections.count()),
          "Every team section must keep its label on mobile",
        );
        await page.locator(".org-flower-map .org-flower-localteam").first().waitFor();
        const localButton = page
          .locator(".org-diagram-column nav")
          .getByRole("button", { name: "Lokalteams", exact: true });
        assert(
          (await localButton.count()) === 1 && (await localButton.getAttribute("aria-pressed")) === "true",
          "The mobile index must have one selected local team control",
        );
        await page.setViewportSize(viewport);
      }
      const localteamActions = page.locator('[data-testid="organisation-localteam-actions"]');
      await localteamActions.locator('a[href="/register_localteam"]').waitFor();
      await localteamActions.locator('a[href="/register_localteam?mode=join"]').waitFor();
      await localteamActions.locator('a[href="/municipalities?view=map"]').waitFor();
      await localteamActions.locator("button").click();
      await page.getByRole("dialog").waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await page.route("**/api/area-search?*", (route) => route.fulfill({ json: [] }));
      await page.keyboard.press("Control+k");
      await page.keyboard.insertText(fixture.municipalityName);
      await page.getByRole("dialog").getByText(fixture.municipalityName, { exact: true }).first().waitFor();
      await page.keyboard.press("Escape");
      await page.unroute("**/api/area-search?*");
      const current = (await json("/api/public/catalogs")).find(
        (item: { isCurrentFrontend: boolean }) => item.isCurrentFrontend,
      );
      // The cloud reads the global frontend catalog. Supply a deterministic public
      // contract without changing global CMS catalog flags or depending on seed data.
      await page.route(
        (url) => url.pathname === `/api/public/stats/${encodeURIComponent(current.name)}`,
        (route) =>
          route.fulfill({
            json: {
              scores: [
                ...Array.from({ length: 12 }, (_, index) => ({
                  published: true,
                  percentage_rated: 100,
                  score_total: 75,
                  municipality: {
                    id: `cloud-${index}`,
                    name: `Public cloud ${index}`,
                    slug: fixture.municipality.slug,
                    population: 100000,
                  },
                })),
                {
                  published: false,
                  percentage_rated: 100,
                  municipality: { id: "private", name: hidden, slug: "private" },
                },
                {
                  published: true,
                  percentage_rated: 50,
                  municipality: { id: "incomplete", name: hidden, slug: "incomplete" },
                },
              ],
            },
          }),
      );
      await page.evaluate(() => {
        (window as unknown as Record<string, unknown>).publicNavigationMarker = true;
      });
      for (const path of [
        `/municipalities?v=${slug}`,
        `/municipalities?v=${slug}&view=map`,
        `/stats?v=${slug}`,
        `/map?v=${slug}`,
        "/news",
        `/${slug}`,
      ]) {
        await clientNavigate(page, path);
        if (path.includes("view=map") || path.startsWith("/map?"))
          await page.locator(".leaflet-marker-icon").filter({ visible: true }).first().waitFor();
        if (path === `/municipalities?v=${slug}`) {
          // Scope to the actual ranking card, not lingering command-palette results.
          const city = page
            .locator(`a[href^="/municipalities/${fixture.municipality.slug}?v="]`)
            .filter({ has: page.locator(".slk-ranking-card") })
            .filter({ visible: true })
            .first();
          await city.waitFor();
          await clientNavigate(page, `/municipalities?v=${slug}-second`);
          await city.waitFor({ state: "hidden", timeout: 5_000 }).catch((error) => {
            throw new Error(`${error.message}; current URL: ${page.url()}; public errors: ${errors.join("; ")}`);
          });
          await clientNavigate(page, path);
          await city.waitFor();
        }
        if (path === `/stats?v=${slug}`)
          await page.locator(".stats-page .vega-embed svg, .stats-page .vega-embed canvas").first().waitFor();
        assert((await page.locator("h1,h2").count()) > 0, `${path} must render content after client navigation`);
      }
      await page
        .getByText("Embedded public page content", { exact: true })
        .waitFor()
        .catch((error) => {
          throw new Error(`${error.message}; URL: ${page.url()}; browser errors: ${errors.join("; ")}`);
        });
      await page.locator(`#block-${chartUuid} canvas, #block-${chartUuid} svg`).first().waitFor();
      await page
        .locator(".blokkli-block-projects-carousel")
        .getByText(`Public project ${config.runId}`, { exact: true })
        .first()
        .waitFor();
      const cloud = page.locator(".blokkli-block-municipality-search-hero");
      await cloud.locator(`a[href="/municipalities/${fixture.municipality.slug}"]`).first().waitFor();
      assertNotIncludes(await cloud.innerText(), hidden, "Word cloud excludes incomplete and unpublished scores");
      assert(errors.length === 0, `Public client navigation must not throw: ${errors.join("; ")}`);
      assert(browserCmsReads.length === 0, "Public widgets must use scoped APIs rather than browser Directus reads");
      const search = await json("/api/content-search?q=Kontakt&types=static_page");
      assert(
        Array.isArray(search.hits) && search.hits.some((hit: { url: string }) => hit.url === "/contact"),
        "Search must return a known published result; HTTP 200 with an empty fallback is not healthy",
      );
      const feed = await json("/api/public/news");
      assert(
        feed.news.some((row: { title: string }) => row.title === newsTitle),
        "News feed must include published news",
      );
      assertNotIncludes(JSON.stringify(feed), hidden, "News feed must exclude draft content");
      await page.close();
    });
    await runner.step(
      "Public CMS detail: temporary upstream failure keeps its status during client navigation",
      async () => {
        const page = await context.newPage();
        const path = `/${slug}-temporarily-unavailable`;
        try {
          await page.route(
            (url) => url.pathname === `/api/public/pages${path}`,
            (route) => route.fulfill({ status: 503, json: { statusCode: 503, statusMessage: "Service Unavailable" } }),
          );
          await visitPage(page, `${config.frontendUrl}/${slug}`, { waitUntil: "domcontentloaded" });
          await waitForHydration(page);
          await page.evaluate(() => {
            (window as unknown as Record<string, unknown>).publicNavigationMarker = true;
          });
          await clientNavigate(page, path);
          await page.locator("main").getByText("503", { exact: true }).waitFor();
        } finally {
          await page.close();
        }
      },
    );
  } finally {
    await context.close();
    for (const row of created.reverse()) {
      if (row.collection === "measure_catalog") {
        const generated = await admin.readItems<{ id: string }>("municipality_scores", {
          filter: { catalog_version: { _eq: row.id } },
          fields: ["id"],
          limit: -1,
        });
        for (const score of generated) await admin.deleteItem("municipality_scores", score.id);
      }
      await admin.deleteItem(row.collection, row.id);
    }
  }
}

# Design guidelines

Persistent project design memory. Read before changing frontend appearance or interaction.

The current appearance is deliberate. The decisions below include small fixes
reviewed from commits `8ee4e4aa` and `4a62c3e3` (2026-11-18/19), including details
previously lost during other agent sessions. Preserve these decisions during
refactors, component reuse and unrelated fixes. A general cleanup or consistency
pass is not a reason to replace them. When a user requests a design change,
update the affected rule and `FEATURES.md` with the implementation. These rules
describe the intended result; implementation paths identify the current reference.

## Theme surfaces, translucent overlays and badges

- The site must remain recognizable behind search/modal tints in dark mode.
  Search uses `bg-black/50` in light mode; the shared dark `.slk-modal-backdrop`
  uses `color-mix(in srgb, var(--slk-backdrop) 50%, transparent)` with
  `--slk-backdrop: #050b11`. Keep the background color alpha at 0.5 and the
  displayed backdrop element at full opacity. An opaque token fill obscures the
  page and reverses this fix. This rule applies to the shared backdrop class;
  media viewers and fullscreen visualizations retain their own treatments.
- Retain separate dark page, surface, subdued and muted levels (`#101820`,
  `#17212b`, `#1f2b36`, `#2a3947`) and visible border levels (`#344454`,
  `#526575`). Use the existing `--slk-*` tokens. Translucent grey borders
  (`border-gray/10`–`/60`) map to these dark border levels in dark mode, never
  to the light-theme solid greys, which read as near-white outlines (for
  example on the `/measures` list cards). Green, blue and orange notices
  keep their semantic tints and readable theme text instead of becoming identical
  dark panels or bright light-theme boxes.
- Status/category chips use `.slk-badge` and its warning, success, info and news
  variants, with paired foreground/background tokens. This includes search,
  nearby municipalities, event/news states, measure labels, project previews,
  tool categories and Wahlcheck double weighting. Compact chip actions retain
  themed hover fills and visible keyboard focus. Rating chips use their score
  scale; identity colors and share artwork retain their fixed palettes.
- Dark ranking cards and rating-colored measure sections use subdued score
  tints, including neutral N/A, with strong/muted light labels. `*-very-light`
  rating backgrounds mix the score tint 50% with `--slk-surface`; do not map
  every score to the same neutral surface. Preserve the saturated semantic
  progress fills and their own label contrast. Dark sector icons use transparent
  SVG masks colored by the heading token, without an opaque image background.
- Keep the municipality filter panel neutral and raised, reserving brand lime
  for selected controls with dark selected text. Unselected controls retain
  readable text/borders and a distinct hover surface. Article text rules must
  preserve the switcher's label and icon colors, including dark text on the
  selected lime background for both the polar chart and treemap.

References: [theme tokens and rules](../src/frontend/assets/css/main.css),
[area result chips](../src/frontend/components/AreaSearchResult.vue),
[sector cards](../src/frontend/components/DetailMunicipalitySectorCards.vue).

## Header, navigation and search handoff

- The Website settings singleton can tint both header rows with the existing
  green, blue or orange theme tokens. Neutral and an empty selection both use
  the untinted theme surface. Carry the selected tint into the teleported
  desktop navigation panel. Keep the 82% surface opacity and 16px
  backdrop blur. The main footer defaults to olive with optional blue and gray
  backgrounds. The social section keeps its own surface.
- Header and footer share the website logo. Fit uploaded artwork inside the
  existing logo space without cropping. Use the dark variant when provided,
  otherwise give a custom light logo a white backing in dark mode. With no
  uploads, retain the bundled theme artwork and the square tablet header logo.
- Keep footer details as plain text with authored line breaks. Empty values
  use the existing localized defaults. A custom copyright notice links only
  to its own optional HTTPS destination.
- Logo, search field and action controls share a vertical center in both expanded
  and compact headers. Shrinking the header must not change the search field's
  dimensions or horizontal position.
- Desktop navigation uses one pill around the label and chevron. Keep separate
  keyboard and click targets and the full 40px row hit area. Inset the pill by
  4px vertically and 2px horizontally. The current section, including a match
  on a child route, keeps its green tint and edge while another menu is open.
  Hover and open states use neutral fills, with a stronger edge when open.
  Anchor dropdowns below the last wrapped row and allow the pointer to cross
  a lower row on its way to the panel.
- Reveal/collapse the navigation smoothly from accumulated scroll intent,
  including small trackpad deltas, while resisting reversal noise. Keep the
  reveal wrapper clipped throughout the transition, hidden navigation inert,
  and close its dropdown on collapse. Preserve measured heights and fractional
  geometry rather than introducing jumps or scrollbar feedback.
- Desktop dropdowns remain compact, themed and viewport-bounded. Switch between
  preview/cards/list layouts through one shell whose position and size animate;
  crossfade its contents. Use the same 82% surface opacity and 16px backdrop
  blur as the header, keeping text, icons and images fully opaque at rest.
  Hovered dropdown items have a 1px inset edge in `--slk-border-strong` without
  changing their size. The 2px keyboard focus outline takes precedence.
  Hovering a plain link in the top row closes the dropdown. Previews
  respond to keyboard focus as well as hover; mobile children retain CMS order,
  thumbnails and descriptions.
- Main navigation and submenu labels can have a decorative icon and a custom
  text color. A dark-theme color takes precedence in dark mode. With no color
  selected, inherit the existing theme, hover and active colors. Keep translated
  labels, focus outlines and active backgrounds. Prefer explicit translation
  keys. Use the dictionary for exact default menu text, including footer
  headings, when no prepared translation is available. Preserve custom labels.
  On mobile a selected icon
  replaces the small top-level image. Keep submenu thumbnails, and show a
  card's icon only once when it already fills the image area.
- While search is open, a navigation dropdown temporarily hides and inerts the
  result panel, preserving its query, results and translucent backdrop. Keep the
  dropdown interactive above the backdrop, and restore the result panel when
  navigation closes or input resumes. Preserve coordinated fade/scale/position
  transitions, Escape priority and reduced-motion behavior.
- In embedded search, the arrow keys select a result and Enter opens its primary
  link. If the selected municipality has an update, contact or registration
  button, Tab moves focus to that button. Enter and Space activate it. Shift+Tab
  returns to the input with search open. Escape from the button restores input
  focus and dismisses the results while keeping the query. Leave ordinary header
  tabbing intact after pointer hover, without a selection or without an action.
  Keep the standalone palette's own focus loop.
- Embedded search tint begins below the measured header. Administrative-area
  suggestions sit above page content but below the fixed header/navigation
  (`z-40` below `z-50`); do not restore the former `z-99999`. Keep result links
  and chip actions separately usable, including touch scrolling. Area-kind
  badges stay muted and distinguish regions, rateable municipalities and other
  administrative areas without competing with rating/status chips.

References: [header](../src/frontend/components/TheHeaderDesktop.vue),
[navigation strip](../src/frontend/components/TheNavigationStripDesktop.vue),
[search palette](../src/frontend/components/TheSearchCommandPalette.vue),
[keyboard action checks](../bin/test_suite/src/lib/searchRatings.ts),
[area search](../src/frontend/components/AdministrativeAreaSearchBar.vue).

## News and event timelines

The sticky timeline background spans the usable viewport with a subtle bottom
shadow. Its inner horizontally scrollable month strip starts, ends and clips at
the page content edges. Keep compact pills (12px text, 18px line height,
4px vertical/10px horizontal padding), 6px gaps and 6px strip vertical padding.
Do not confine the background to the reading column, enlarge the timeline back
into a tall navigation row, or introduce horizontal document overflow. Use the
measured `--slk-timeline-width` to account for the reserved scrollbar strip.

References: `.slk-timeline-navigation`, `.slk-timeline-links` and
`.slk-timeline-pill` in the shared CSS, plus
[timeline measurements](../src/frontend/composables/useTimelineNavigation.ts).

## Page gutters and content widths

The default layout owns one outer gutter through `--slk-page-gutter`: 16px below
640px, 24px from 640–767px, and 32px from 768px upward. Standard content is fluid
up to a usable width of 1280px, centered inside that gutter. Measure against the
usable document width, excluding the reserved scrollbar strip. At 960px, ordinary
page headings and content start 32px from each usable edge.

Do not add horizontal padding or breakpoint-stepped Tailwind `container` widths
to page wrappers. Cards, panels, forms and authored blocks retain their internal
padding. Preserve explicit narrower detail/reading widths and centered forms.
`.cms-page-shell` supplies vertical spacing only; authored Blökkli padding,
including `none`, and full-width backgrounds remain independent.

`contentWidth: "full"` removes the 1280px cap, while retaining the shared gutter.
The data overview uses this for its visual panels; its introduction and supporting
information retain their standard width caps. Dashboard panels do not add a
second outer margin. Header/footer spacing, standalone Wahlcheck embeds and
wizard-specific internal padding follow their existing layouts.

### Route inventory

Source inventory covers all maintained page routes. The pre-change browser audit
at 960px measured jobs/list and detail at 8px, ranking/data/donations at 24px,
home/CMS/tools/measures at 32px, organisation at 40px, and container-based listings
at about 105px. The shared layout replaces those separate outer-spacing rules.

Browser verification on 2026-11-18: the shared geometry matrix passed in both
themes at all listed widths. Manual 960px checks passed for job, event, measure,
project and tour details and the map. The sampled municipality returned a
restricted/empty state; the sampled regional detail timed out during hydration,
so its completed layout still needs browser acceptance. Native and deployed
verification require their own environments. Before/after screenshots are local
artifacts under `.reports/layout-gutters/`.

| Route family                                 | Routes                                                                                                                                              | Width treatment and regression coverage                                                                                                                                                                                                                 |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Standard overview/listing                    | `/jobs`, `/organisation`, `/municipalities`, `/news`, `/events`, `/projects`, `/tools`, `/measures`, `/stats`, `/contact`, `/elections/wahlcheck`   | Shared 1280px grid; targeted browser geometry at 960px in both themes. Jobs/news also cover 390, 639, 640, 767, 768, 1024 and 1440px. Contact keeps its inner form cap.                                                                                 |
| Thesis topics                                | `/abschlussarbeiten`                                                                                                                                | Shared outer gutter, left-aligned list with an explicit 896px cap. Targeted desktop light and narrow dark browser checks cover focus and horizontal fit.                                                                                                |
| Event-series listing                         | `/events/series/:slug`                                                                                                                              | Shared grid; targeted 960px geometry with the Public Navigation fixture.                                                                                                                                                                                |
| CMS and homepage                             | `/`, `/:slug`, nested CMS paths                                                                                                                     | Shared outer gutter; authored block widths/padding and legacy prose widths remain. Homepage and the Public Navigation CMS fixture have targeted browser geometry; arbitrary authored combinations and editor geometry remain manual-only.               |
| Narrow reading/details                       | `/news/:slug`, `/events/:slug`, `/projects/tours/:tourSlug/:stopSlug`, `/measures/:slug`, `/jobs/:slug`, `/municipalities/updates`, `/regions/:ars` | Preserve explicit caps: 768px for news/events/station reports, 1024px for measures, 1152px for jobs, 896px for updates/regions. News/event/measure fixture details and updates have targeted gutter geometry; the other detail caps remain manual-only. |
| Forms and donations                          | `/register_localteam`, `/projects/submit`, `/spenden`, `/elections/thesen/:access_token?`                                                           | Preserve form/donation layout caps and internal padding. Registration/project forms have targeted 960px geometry; donation and candidate-page geometry remain manual-only.                                                                              |
| Data                                         | `/data`, `/data/:slug`, `/data/:slug/:collection`                                                                                                   | Overview visual panels are uncapped with one gutter; area and collection details use the standard shell. Overview has targeted geometry at every listed width in both themes; detail gutter geometry remains manual-only.                               |
| Composed municipality/project/tour/map pages | `/municipalities/:slug`, `/projects/:slug`, `/projects/tours/:tourSlug`, `/map`                                                                     | Shared outer gutter; preserve internal cards, charts, map canvases, tour spacing and viewport-wide backgrounds. Existing municipality/tour/map interaction regressions are partial coverage, without dedicated gutter assertions.                       |
| Election guide/wizard/embed                  | `/elections/:slug`, `/elections/wahlcheck/:municipalitySlug`, `/embed/wahlcheck/:municipalitySlug`                                                  | Guide/wizard inherit the outer gutter and retain internal spacing. Embed uses its own layout. Existing election/embed regressions are partial coverage; no dedicated gutter assertion.                                                                  |
| Redirects and empty legacy route             | `/backend`, `/feedback`, `/stats/:ars`, `/spenden-statt-schenken`, `/measures/sectors/:sector`, `/measures/sectors`                                 | Retain redirects and the empty legacy sector index; no content gutter of their own. No dedicated gutter test.                                                                                                                                           |

The shared assertions live in `bin/test_suite/src/lib/pageLayout.ts`, called by
`cssMigration.ts` and Public Navigation's “Public layout: shared gutters, narrow
content and full-width dashboards” step in both development profiles. They check
actual element bounds, width caps, symmetric gutters, heading alignment, CMS
wrapper padding and dashboard panel alignment. Existing component regressions
cover explicit authored zero padding; mixed full-width backgrounds and live
editor geometry also require visual review.

## CMS page composition

The default layout owns the header, footer and outer gutter. Place an authored
section before or after the entire coded body. Keep coded forms, maps and
full-width visualizations outside the blökkli provider. A replacement renders
only the CMS body. Markdown uses the same sanitized prose styling as other
CMS text, with a centered reading width.

The seeded donation block owns its vertical padding when it is the only block.
Keep the original centered two-column grid at desktop widths, stacked layout
on small screens, orange CanonicalButton and Betterplace iframe with its
visible fallback link. Preserve the existing translated copy for unset fields.

### Editable campaign stories

Keep the standard SLK hero scale, shared gutters, heading-coloured CanonicalButton
actions and the original campaign text. The campaign poster uses flat inks and
offset dots around the real state outline. Keep the workshop text in document
order. A sticky illustration follows the current step on wide screens, with
inline artwork on narrow or short screens, in the editor, in print and with reduced motion.
Keep the step and poster heights aligned on desktop. Bound the whitespace even
on tall displays and let longer chapter text expand to its natural height.
Keep unpublished nested blocks legible in the editor without multiplying opacity.
Give each campaign block a distinct monochrome picker icon. For direct draft
links, show signed-out editors the internal login and keep the requested URL.
Explain an empty preview without disclosing another editor’s identity.
Only render a team voice with both quotation and attribution. Keep the full
funding acknowledgement and the uncropped logo on a white backing.

The authored assessment graphic is an inline SVG with a matching municipality
selector. Label assessment progress separately from workshop locations, include
the catalogue, and keep form entry available without a map selection. Preserve
manual entries when changing the selection. Preview cannot submit enquiries.
See [campaign delivery](../src/directus/cli/README.md#nrw-2027-campaign-draft)
and [campaign checks](../bin/test_suite/src/flows/campaign.ts).

## Social link artwork

Keep the full horizontal SLK logo and a 48px safe area for meaningful
content on 1200×630 share images. Use a fixed light canvas, Roboto Condensed
Bold for the title and Inter for supporting text. The homepage pairs its
translated headline with the full flower. Section illustrations and accent
colors distinguish landing pages. Use a large, bold topic label on detail
cards. Keep ranking lime (`#AFCA0B`), success projects and tours light blue
(`#16BAE7`), measures gray (`#505050`), statistics and data orange
(`#F39200`) and news green (`#339737`). Contain editorial and measure covers
in a square tinted panel to preserve the entire image. Without a teaser,
fill the right half with a full-height rectangular tint behind the round
section icon, flower or Wahlcheck logo. Keep the title separate and measure
long compounds before wrapping or truncating them.

Municipality shares use the same polar score colors, area scaling and ring
layout as the page, with the localized total in a lime box. Keep the catalogue
version in the image URL to select the assessment and omit it from the artwork.
Use bundled dark-ink sector outlines when CMS icons are missing or unavailable.
Use the public municipal teaser as a background, fading to white behind text and keeping an opaque
chart backing. Preserve the white fallback when there is no photo. Use only a
published complete assessment. Never infer a score for unrated areas.
The [route inventory](../FEATURES.md#social-preview-types-by-route) records
the fallbacks and checks. Job download formats retain their own safe areas.

## Catalogue sectors

Municipality polar charts and their rings display the sectors assigned to published
measures in the selected catalogue. Sector area retains square-root scaling, the
existing score colours and neutral radial dividers. Ring labels and click targets
follow the same sector order. For six sectors, preserve the staggered layout of the
original ring with large outline icons, inward-facing label alignment and Roboto
Condensed at 12 units on a 320-unit canvas. Wrap the actual translated titles to
the available width along the curve. Use the transparent CMS artwork tinted with
the strong text colour in both themes, falling back to the regular icon when it
is the only one available. Other counts and longer labels use the slice midpoint.
Keep the ring opening aligned with the 58% chart diameter. See the [polar ring](../src/frontend/components/RingPolar.client.vue)
and its [layout](../src/frontend/utils/polarRing.ts).

The municipality summary and election checklist PDFs use the same polar ring
layout, sector order, light-theme colours and square-root scaling. Keep the
large cover diagram and the compact table diagram aligned. Fit label lines
inside their slots with the bundled Roboto Condensed font. Use the transparent
sector artwork in dark ink, with the regular icon as a fallback. The table
keeps its own report order and regular artwork. Centre the rank inside the pin.
Reserve a column for the QR code so long municipality URLs wrap beside it.
See the [PDF sector data](../src/directus/extensions/endpoint-pdf-service/src/polarChart.ts)
and [Typst chart](../src/directus/extensions/endpoint-pdf-service/typst/visualization/circular_barplot.typ).

Keep the catalogue-wide rank in both pins. Use the space below the cover
chart for the size group, population threshold and rank within that group.
Highlight the selected municipality, preserve tied ranks and mark any gaps
between leaders and the closest higher and lower scores. Link the QR code
to the selected catalogue. Keep the compact chart and table together on
page two for the normal 37 measures. Repeat table headings on overflow
pages so longer catalogues and names stay readable. Identify the selected
municipality and catalogue in the document title and name the municipality
again above the peer comparison. Place the PDF button and its labelled sector
checkbox side by side below the progress bar. Let the label wrap and keep
both controls clear of the mobile menu on focus. Leave the checkbox unchecked
by default. Keep the catalogue version and sector choice in the public PDF
URL so copied links and reloads show the same report. A bare report link
follows the public profile’s catalogue selection. Keep election answers
in the POST body. Each populated sector starts on a new page in report
order, with a score bar, a count, its share of the applicable measure
weight and any available introduction. Pair tinted rows with icons and
labels. Underline measure names that link to the original assessment.
Include social impact in the summary table. Repeat all four catalogue indicators
under the linked name on sector pages. Keep the implementation rating separate,
show zero as 0 and use a dash for an absent value.

Sector cards retain the original SVG artwork where configured and use the
transparent themed mask for dark variants. The ring and cards share a
[local SVG mask](../src/frontend/components/ThemedSectorIcon.vue) with the CMS
artwork loaded as an image. External CSS masks require CORS headers that the
production asset host does not provide. Incomplete
assessments retain visible measures without a sector in a separately labeled
accordion. See [the sector migration inventory](MEASURE_SECTOR_MIGRATION.md).

## Newsletter signup

Keep the email and button compact until signup begins. The footer, newsletter
block and post-registration offer use the same local verification form.
Show the contact form’s addition question and ALTCHA after interaction.
Keep the address and list selection on retry, refresh consumed verification
and keep the verification controls keyboard accessible in both themes.
Clearing the address removes previous answer errors and resets the arithmetic
answer. A challenge retrieval failure still offers a retry. The internal login
clears account-specific prompts when the address changes and clears the password
when the address is removed.

## Measure catalogue and details

Open the catalogue in card view, including filtered sectors and older versions.
Keep list and treemap available through the view switcher and explicit `view`
links. The measure title uses the standard gray page heading scale and weight.
Keep the spacing below the whole ID and title row and wrap long names within
the content column.

Use a gray CanonicalButton in the measures hero for the selected version’s
PDF. It opens a native document and covers the entire catalogue even when
the list is filtered. A copied PDF URL keeps the selected catalogue ID.
The bare PDF URL opens the current public version. Label the separate spreadsheet
download with the catalogue name and XLSX. Offer the high social impact filter
and descending sort only for catalogues with at least one social score. Never
keep a hidden filter active. High impact includes scores 4 and 5. Low costs
and low resistance include the two easiest grades. Sort missing values last.
Let long version names, sector names and translated filter labels wrap within
their pills so the whole label remains visible on narrow screens.
The German report
uses the SLK logo, a lime rule, linked contents and sector headings in the
catalogue order. Keep short entries together and allow long criteria to flow
across pages. Distinguish missing indicators from zero. See the
[Typst template](../src/directus/extensions/endpoint-pdf-service/typst/measure_catalog.typ).

## Measure indicators

The measure detail and the expanded municipality measure use one shared
indicator layout. Climate impact, social impact, political feasibility and
costs occupy four equal columns when the section is at least 24rem wide.
Narrower sections use two columns. Use the same five-step bars and themed
colors throughout. An unset social impact has a translated text state, while
zero is a score and displays an empty meter.

References: [measure details](../src/frontend/components/StaticMeasureDetails.vue),
[indicator](../src/frontend/components/FeasibilityBarChart.vue).

## Rating history, practice and project discovery

Show the last substantive assessment date only when there is a verified edit
for the visible catalogue. Place the same compact history above the sector
accordions on both layouts. Use translated direction labels and the original
rating markers with text so changes remain understandable without colour.
Show three entries initially and offer a disclosure for up to ten.

The practice action in the measures header opens an inline example above the
filters. Show the real EN_03 v1.0 criteria and indicators alongside a clearly
labelled fictional source. Follow the structured questions and pair rating
icons with colour names and percentages. Keep the exercise separate from real assessments. Use native radio
controls, visible focus, announced hints and a focusable completion heading.
Offer replay from the first answer onward, including after hints and success.
On project details, keep the existing return navigation and place the canonical
similar and contrasting project links after the article. Omit a link when its
recommendation is unavailable.

## Standard page heroes

- Do not pair a large heading with a decorative small all-caps eyebrow/overline above it. Start with the heading; put useful context in the introduction instead.
- Use `font-heading text-4xl font-black sm:text-6xl` for the hero `h1`, with `mb-4`. This is the shared scale in news, events, jobs, tools, projects, and measures. Do not enlarge a standard hero to `text-5xl sm:text-7xl` or add a one-off line height or tracking treatment.
- Use the page's established heading color: for example `text-gray` for organisation/measures, `text-stats-dark` for news/events/tools, `text-orange` for jobs, and `text-light-blue` for projects.
- Keep introductory copy at `max-w-3xl text-lg leading-relaxed text-gray`. Do not add a desktop `text-xl` size or extra font weight to a standard introduction.
- Use the existing `mb-8` or `mb-10` header spacing to suit the page. Optional hero actions use `CanonicalButton`, a relevant icon, and the heading's color, preserving the component's shared styling.
- Keep the Erfolgsprojekte RSS subscription as a compact, underlined link below the primary project actions. Preserve the existing button row and page gutters.
- Keep section headings subordinate to the hero, normally `font-heading text-3xl font-bold`. Use smaller headings inside detail panels and member cards instead of increasing every heading level together.

Reference implementations: [news](../src/frontend/pages/news/index.vue), [events](../src/frontend/pages/events/index.vue), [tools](../src/frontend/pages/tools/index.vue), [organisation](../src/frontend/pages/organisation/index.vue).

## Thesis topics

Use one column of flat, square disclosures with a themed edge. Keep the title,
optional plain-text preview and discipline badges visible when collapsed. Use
shared filter pills for multi-select disciplines on a neutral panel. Keep
politics and administration red, informatics blue, and climate management and
environmental engineering green across the filter pills and badges in both themes.
Expanded topics show the Markdown description and put degree levels next to the
shared contact copy and action.
Disclosures work with the keyboard, have a visible focus outline and expand
without animation.

In Directus Data Studio, the title leads the collection table and edit form.
The table follows the title with translated discipline badges, green degree badges
and publication status. Discipline badges wrap and match the public colors.
The edit form uses the standard checkboxes and shows older discipline assignments
under their current labels.

Reference: [thesis listing](../src/frontend/pages/abschlussarbeiten/index.vue).

## Data product availability

For a checked no-data summary or a regional transport area without connections,
replace the entire detail layout with a compact, responsive strip. Keep the
product title, a short description, the area name and a localized report action
that opens the contact form with the product and area filled in. Do not mount
empty charts, maps or their placeholders. Keep valid zero values visible. A valid aggregate remains useful
when a comparison is absent. Malformed or unavailable responses retain a
separate loading-error state.

## Loading stability

- Avoid page layout jitter or motion while content loads. Reserve space for asynchronous images, maps, and other content using known dimensions, aspect ratios, or stable containers.
- Reveal natural-size decorative images only after they have loaded and decoded. Keep their frames and captions hidden and unfocusable until the final layout is ready; reveal adjacent postcards together so one loading image cannot move another.
- Keep already displayed content visible while replacement content loads. On tour station changes, retain the previous decoded postcard set and its position until the active station's replacement previews have settled and at least one is ready, then swap the set atomically. Never clear the old set temporarily, animate the swap, or let a late download from an earlier station replace the active station. If all replacements fail, retain the previous set; a station with no media intentionally clears it.
- Do not animate loading content into position or visibly resize it when loading completes. Keep gallery frames stable when switching between image formats or videos, and preserve the page's scroll position when opening and closing overlays.
- Give active tour postcards high fetch priority and size responsive requests to the postcard width. Keep hidden stations lazy.
- Tour map postcards retain their natural, uncropped image proportions, readable
  themed frames/captions and individual rotations. Pairs stay separated inside
  the scene: the desktop pair container uses `min(40rem, 48vw)` with a 3rem
  column gap and matching position calculations. Preserve the responsive
  placement and hover stacking rather than squeezing two images into the old
  single-photo width. Failed previews remain hidden and inert.

## Election pages

- Follow the jobs cards: square corners, a 1px `--slk-border` edge, `--slk-surface` background and consistent padding. Use underlined headings and visible keyboard focus for linked cards instead of raised shadows or hover scaling.
- Keep introductions outside panels. Center the Wahlcheck overview, including its introduction, election cards and three illustrated instruction steps; use one/two/three election columns on mobile/tablet/desktop. Municipal guide and candidate introductions stay left aligned. These pages use the standard hero scale in `text-stats-dark`; the wizard and embeds keep compact, centered headings, logos and instructions.
- The overview uses the shared site header and its SLK logo. Do not add a second page-level SLK masthead; keep the distinct Wahlcheck campaign artwork in the introduction.
- Separate supporting information with spacing, labelled sections and dividers instead of nested tinted boxes. Keep best/lowest sector summaries in flat green/blue tinted boxes with shared padding and readable theme text. Retain semantic answer, weighting, warning and result colours, plus recognisable radio controls, progress markers and tabs. Answer outlines appear for keyboard focus, while clicks retain the answer sparkle without a focus ring.
- Wahlcheck statement text uses its natural height, capped at 20rem on mobile and 14rem from 640px, with a compact 0.75rem gap above the agreement controls. Short statements must not reserve an empty fixed-height area; long statements remain keyboard-scrollable. This replaces the fixed-height rule introduced on November 19 after the excess space was reported. Advance question cards out to the left and in from the right using viewport-width travel; reverse when going back. Clip only at the viewport, not the question panel or page gutters. Outgoing cards are inert; reduced-motion preferences disable the slide and answer sparkle.
- Above the active statement, show its position, total and answered count in one wrapping status line. Exclude skipped statements. Put the answer and weighting totals above the summary list. Keep the question navigation row itself free of counters and separators. From 640px, compact official LocalZero and SLK logos occupy the left side of that row; below 640px they remain in the project footer. Later steps retain the project footer. Show the cooperation credit and both project logos only for elections whose `date_created` is on or after 23 November 2026 at 00:00 Europe/Berlin. Never use `date_updated`; hide this branding when the creation date is missing or invalid. Keep unbranded desktop question actions right aligned. The shared branding has no background or separator and places a subdued, translated cooperation credit above the logos, left aligned beside desktop question navigation and centered in the footer. Keep SLK on the left and LocalZero on the right in both placements. Keep the official LocalZero logo yellow on every surface. Use standard SLK artwork on light surfaces (including LocalZero’s palette), and light SLK artwork on the normal dark surface. Links open the project websites in new tabs and retain visible theme-aware keyboard focus. Back actions use CanonicalButton’s filled variant. Embeds never restore the global site footer. Embedded Wahlchecks use German translations, independent of the browser language and website locale cookie; regular pages retain their existing locale selection.
- Personal results story graphics retain their earlier gradient backgrounds, soft glows, rounded ranking cards and callout. This artwork is an exception to the flat page-panel styling; retain the reserved story safe area and all five results at narrow preview widths. Preserve supplied official artwork and LocalZero's palette, Fabrikat fonts and logos. The fallback wizard wordmark uses white lettering in normal dark mode, retaining the green mark; LocalZero keeps dark lettering.
- Retain answer sparkles, completion confetti and functional question/step transitions. Render completion confetti through a body-level portal so transformed wizard steps and panel spacing cannot constrain the fixed viewport overlay; embedded Wahlchecks use their own document body. Remove the overlay when leaving results. With reduced motion enabled, skip the confetti and step transition as well as the question slide and sparkle. Do not add decorative entrance sequences, glowing page backgrounds or pulsing share badges.
- The checked weighting control in the normal theme shows only white “2×” on its orange circle, without DaisyUI’s black tick. The LocalZero theme alone retains the tick and navy “2×” on yellow. Use a single labelled checkbox per answered row. Space and Enter toggle it, and keyboard focus outlines the whole row.
- After keyboard navigation, focus follows the new statement or step heading without scrolling the surrounding document. Initial page loads and pointer answers leave focus alone. If a ballot fails to load, offer an in-place retry and a link back to the themed overview. Preserve a shared result in memory for retry after stripping it from the address bar.
- The active question marker stays solid green with white content even when
  already answered; keep its checkmark and `aria-current`. Active, completed and
  unanswered treatments are mutually exclusive. Forward/weighting/show-results
  navigation labels retain explicit white text in normal and LocalZero themes.
- Platform share actions use outline CanonicalButtons with monochrome platform
  icons in the icon compartment and translated labels: one column on mobile,
  two from 640px. Preserve busy/disabled states during story generation and the
  existing download/copy feedback. Do not replace them with platform-colored pills.

## Jobs, municipality panels and organisation identity

- The `/jobs` landing page uses the standard orange hero and a compact grid of
  five flat panels. Each panel has an orange CanonicalButton with a relevant
  icon and a short description. The buttons use the full panel width on phones.
- Employment at `/job-market` and the working student, internship and volunteer
  listings share the orange hero, hero actions, flat cards and responsive grid. Compact category
  links wrap on narrow screens and identify the current page with an underline
  and `aria-current="page"`. Direct job detail visits link back to the matching
  category.
- Job cards use square corners, a single themed border, surface background and
  24px padding. Keep complete wrapping role titles, an organisation name/logo,
  and plain metadata below a divider; hover/focus underlines the title. Do not
  restore raised hover motion, rounded shadow cards or decorative type badges.
  Show available salary/hourly wage beside weekly hours in the same wrapping
  metadata row, with no separator when either value is absent. Prefer hourly
  wage for working students and salary for other paid types; omit employment
  compensation for volunteer roles. Preserve authored currency, ranges and units.
- Job sharing opens a native, labelled dialog from an outline CanonicalButton
  below the orange contact action. Keep its backdrop translucent at 50% in both
  themes, its preview frame stable across formats, and the decoded previous image
  visible during replacement. Disable image actions until the selected image is
  ready; link actions remain usable. Escape restores focus to the share trigger.
  Platform actions use monochrome icons and shared outline canonical styling.
- Job share artwork has a fixed light brand palette, official SLK artwork and
  readable organisation text, with a validated raster logo when available. Export
  Story at 1080 × 1920, feed at 1080 × 1350 and link previews at 1200 × 630. Story
  content stays inside 72px side insets, 288px top clearance and 672px bottom
  clearance, including logos and the CTA. These are project defaults pending
  physical Instagram acceptance, not universal platform specifications. Guides
  appear only over the preview. Employment emphasizes hours/pay, early-career
  roles put the period first, and volunteering leads with a short task excerpt
  when space allows. Preserve pay before optional excerpts and never infer units.
- Job details retain an unboxed heading and one bordered content panel with
  divided sections, beside a 20rem sticky facts sidebar from `lg`; on mobile the
  facts/actions precede the content. Do not turn each prose section into a
  separate card or add decorative heading dots. The detail title deliberately
  uses `text-3xl sm:text-4xl lg:text-5xl font-bold`, rather than the overview hero
  scale. Keep the orange canonical contact/application action below the facts.
- Rated and unrated municipalities share the brand-lime municipality-name hero
  and facts card. Do not restore a state label above the name or a placeholder
  score bar on unrated pages. Preserve the general introduction, labelled
  catalogue version, rank marker, full-width rating progress and compact native
  PDF control on rated pages. Desktop keeps two-thirds content/one-third sticky
  sidebar; mobile stacks the same information.
- Place the translated city type immediately below the population in the
  shared facts card. Keep an unrated municipality’s administrative designation
  separate. For unrated areas, show the city type only when Stadt.Land.Zahl
  explicitly marks the area as eligible for municipal rating, including
  eligible city-states. Show the legacy type only when the population cannot
  determine a size. Keep the two existing ranking groups and filter icons.
- Show the municipality teaser between the collapsible description and facts.
  Overlay the wrapping credit at the bottom of the photo on hover or keyboard
  focus in both themes. Show it by default on devices without hover. In credits
  separated by middle dots, link the author and license names to the web URLs
  following them. Preserve plain text and crop notes. Omit the figure and credit
  together when the image is missing or fails. Keep the existing Markdown
  sanitization and interpret simple legacy line breaks as newlines.
- When the current assessment is missing or incomplete, show the latest
  fully published older assessment if available. Identify the older catalogue,
  explain that its score and rank are historical and omit the current link.
  For an explicit historical visit, offer a link to the current assessment
  only when it is public and complete. Keep preview selection independent.
- While an assessment is locked, keep the municipality hero, facts, public
  projects and navigation visible on phones and desktops. Use a static grey
  polar grid with a central lock and translated explanation. Keep the illustration
  independent of the catalogue and results. Link to the public measure catalogue
  with only the selected version. Omit chart controls, ranks, scores,
  progress, PDF export, history, sectors and measure disclosures. Keep the
  authorized preview separate from this public view.
- In an incomplete preview, match the faded unrated icon to a translated
  legend entry and label the expanded assessment. Explicitly inapplicable
  measures keep their neutral surface and explanation.
- Municipality notices and lower actions remain compact bordered orange/green
  tinted boxes with small semantic icons and canonical actions. Reuse
  `MunicipalityActionBox`; keep older-catalogue notices pale blue with text links
  and their separate orange update callout. Sidebar statistics/elections/history
  actions share one neutral box with full-width outline canonical buttons and
  large icons. Nearby cards retain themed surfaces and a blue-tinted image area.
- Reuse `OrganisationLogo` in job cards/details, project cards and article corner
  triangles. Prefer the CMS `logo_dark` artwork in dark mode, with the existing
  LocalZero fallback. When no dark artwork exists, retain the light logo on a
  white backing so it stays legible. Preserve aspect ratio with `contain`; do not
  crop or blanket-invert official artwork. Article/project corner triangles use
  the theme surface instead of an unconditional white triangle.
- Organisation team details retain a clear team title, icon-labelled contact
  links, readable task lists and separate adjacent leadership/member rows.
  Leadership is not repeated among regular avatars. Preserve the diagram's
  layout stability while switching teams, and the matching `RobotoCondensed`
  diagram font. The compact avatar labels follow the rules below.

References: [jobs landing page](../src/frontend/pages/jobs/index.vue),
[job listings](../src/frontend/components/Jobs/ListingPage.vue),
[job card](../src/frontend/components/JobOfferCard.vue),
[job detail](../src/frontend/pages/jobs/[slug].vue),
[municipality hero](../src/frontend/components/MunicipalityDetailHero.vue),
[action box](../src/frontend/components/MunicipalityActionBox.vue),
[organisation logo](../src/frontend/components/OrganisationLogo.vue),
[organisation page](../src/frontend/pages/organisation/index.vue).

## Organisation Teams diagram

The `/organisation` main visual is a generated, data-driven donut diagram in SVG,
not hand-placed artwork. Do not reintroduce fixed bubble coordinates, petal
shapes, glass effects or member dots.

- Geometry comes from `shared/organisationFlowerLayout.ts`. The centre is a plain
  surface disc without a border, holding the square SLK logo, using the light and dark theme artwork
  without inversion. The inner ring has one section per category, in the order
  Koordinationsteams (centred at the top), Thementeams, Projektteams and Lokalteams. The
  outer ring has one section per Team and reaches the edge of the diagram. All
  sections are plain annular segments with even gaps. A category section spans
  exactly its Teams, and every category keeps at least 46°, so the rings stay
  aligned for any number of project Teams.
- Colour builds towards the centre so the eye has a focal point. Only the
  inner category ring uses the saturated brand tokens in
  `ORGANISATION_CATEGORY_COLORS`: Koordinationsteams yellow (`#ffd400`),
  Thementeams dark blue (`stats-dark`), Projektteams orange (`slk-orange`) and
  Lokalteams dark green (`olive-green`), with dark (`#18222f`) or white text,
  whichever contrasts more. Initials on photo-less member cards mix the accent
  with `--slk-text-strong`, so light accents such as yellow stay readable. Every Team section, the Lokalteams map section
  included, is a tint of its category colour mixed into `--slk-surface` (28% in
  light, 35% in dark mode) with `--slk-text-strong` labels and icons, so the
  chart shows four calm colour families rather than one saturated colour per
  Team. Completed project Teams use the same tint of neutral grey (`#9d9d9c`).
  The detail panel, member avatars and highlights use the same category
  colour; the CMS Team colour does not colour the page. In dark mode the map
  uses a muted surface fill and light-grey Lokalteam dots.
- Labels are horizontal. Every label of a ring uses exactly the same font size:
  the largest at which all labels of that ring fit inside their sections. No
  single label shrinks on its own. Team labels may break at authored soft
  hyphens or German compound boundaries to raise that size; category names stay
  whole at a smaller size first. Only a label that cannot fit horizontally at
  the minimum size becomes a straight label aligned with the ring, at the same
  size; labels never bend or read upside down.
  Keep the Team labels and icons visible at every width. Below 640px a wrapping
  filter-pill index also offers larger selection targets. Above 24 teams, show the grouped
  index at every width in place of the diagram. A failed request offers a
  translated retry action. Only a successful empty response shows the empty state.
- The Lokalteams section shows the Germany map with one small neutral
  `mid-gray` (`#707070`) dot per draft or published Lokalteam with a geolocated
  published municipality. Use only rounded municipality coordinates from
  `/api/public/localteam-locations`. The map links straight to
  `/municipalities?view=map`. The map entry `localteams` shares its category
  control in the index. Its fragment opens the category, including from old
  links. Other teams in this category have their own details. The category
  offers CanonicalButtons to the map, to found a Lokalteam
  (`/register_localteam`), to join one (`/register_localteam?mode=join`) and to
  search. The search button behaves like a click on the header search bar
  (and Ctrl+K): it focuses that bar, and opens the standalone palette only
  where no header bar exists, such as on phones. Searching by published local
  team name leads to the associated municipality.
- Sections are keyboard buttons (`aria-pressed`, Enter/Space). The diagram is a
  single tab stop with roving focus (the last focused section, else the
  selection, else the first category). Left/Right move around the current ring
  (Right is clockwise), Home/End jump to its ends, Up moves outward from a
  category to its first Team and Down inward from a Team to its category. The
  hint under the heading mentions the arrow keys. Hover and the
  active state darken the fill slightly; nothing moves. The active section keeps
  the dashed `--slk-text-strong` ring; keyboard focus uses a solid 4px ring.
  Reduced motion removes the transition and makes fragment and member jumps instant.
- Every Team label carries an icon above its text, in the label colour, and the
  detail panel repeats it before the Team name. Icons are Material Design Icons
  path data embedded in `shared/organisationTeamIcons.ts`, so they render during
  SSR without the Iconify API. Teams without their own icon, such as new project
  Teams, use their category icon. The Lokalteams map section has no icon.
- Team pills, filter pills and member-card chips carry no coloured dot markers.
- The detail panel shows category and project-status badges, a Team description
  rendered with the shared sanitized CMS rich text and prose styles,
  contacts, tasks, leadership, members and the Team's published jobs (with an
  empty state linking to `/jobs`). Teams that do not accept jobs, such as
  Planungsteam and Vereinsvorstand, omit the jobs section entirely. A category
  section shows its description and its Teams. The panel always takes its
  natural height beside the diagram: it never clips or scrolls internally, and
  the stable page scrollbar gutter keeps the diagram width steady.
- Member cards are 4:5 photo cards with a medium shadow (`shadow-md`). The photo keeps the blurred fill and
  uncropped `object-contain` image, or the initials gradient. A bottom frosted
  overlay (`backdrop-filter` blur on 64% white, or 64% `--slk-surface` in dark
  mode, more opaque where blur is unsupported) always has room for two name lines
  (heading face, 28px/32px). A name that fits one line stays on one line, centred
  vertically; longer names wrap at spaces into at most two lines, with the full
  name as title. Next to the name, an opt-in public email appears as a round mail-icon button with a thin 1px `--slk-text-strong` ring, so it stays crisp on the frosted overlay,
  instead of the written-out address. Team chips and the rich-text bio follow below; bio lists
  render as compact bullets. Cards of the selected Team come first, with its
  colour as the border.

References: [diagram](../src/frontend/components/Organisation/FlowerDiagram.vue),
[layout](../src/frontend/shared/organisationFlowerLayout.ts),
[detail panel](../src/frontend/components/Organisation/TeamDetailPanel.vue),
[member card](../src/frontend/components/Organisation/MemberCard.vue).

## Data explorer and visualization details

- Show map export controls on touch screens and on keyboard focus. A failed
  feature tile must leave a visible warning with a retry action and disable
  image export. Keep the map usable when a separate data download fails and
  offer to retry the download.
- Keep `/data` visual panels full width within the shared gutter. From 1024px,
  use equal unboxed columns: chooser/histogram on the left, compact filters/search
  and map/legend on the right, with aligned edges. The complete information row
  sits below both columns at the standard centered width. Narrow layouts order
  chooser, controls, map, information, histogram; the chooser is collapsible on
  mobile. Panels share themed borders, 8px corners and consistent inner padding.
- Product matrices respond to their container width (two/three/four columns),
  with the coming-soon tile filling remaining cells. Show all chooser cards
  without an internal scrollbar or automatic card scrolling. Preserve the
  selected card's 4px theme-aware ring, surface offset and separate keyboard
  focus indicator, including padding that keeps these rings unclipped.
- Preserve the map footprint through SSR, asynchronous mounting and first load:
  `data-overview-map-size` is shared by placeholder/live map and reserved outside
  `ClientOnly`. Desktop uses the portrait 4:5 ratio with 420–760px height bounds;
  smaller screens use `clamp(320px, 60svh, 520px)`. Keep the gray initial loading
  pulse and reduced-motion support. Missing published overview capability has a
  static translated pending screen; errors retain a distinct recovery state.
- After the CMS visibility check, render the `/data` introduction and dashboard
  frames without waiting for SLZ. Use the same responsive product matrix and
  104px card height for placeholders. Show loading, empty and error states
  separately. Enable state and district selectors independently as their options
  arrive. The histogram must never hold back the map or the rest of the page.
  Keep the translated construction notice free of dashboard requests.
- Detail chart SSR previews exist in both palettes and swap atomically to the live
  chart inside its reserved frame. Theme changes update the existing chart
  without blanking, refetching, recompiling or losing zoom/selection. Histogram
  loading reserves the chart height without an extra visible loading row.
  Split chart/KPI/image-text layouts stack on narrow screens; do not force two
  squeezed columns or restore oversized empty product-section heights.
- Keep category-axis labels without duplicate generated bar-text overlays when
  that axis is visible. Quantitative ticks/labels remain visible, including after
  resize/fullscreen; charts with hidden category labels retain adaptive labels.
  Municipality reference rules use the chart foreground color while preserving
  their dashed stroke and position. Dark overview-map boundaries stay `#344454`
  on creation and theme changes, with selection emphasis intact.
- Cycling network classes use matching categorical colors in maps and the main
  infrastructure chart: car-only roads are `#111111` in light mode and white in
  dark mode, roads with cycling facilities are `#2563eb`, and cycle-only routes
  are `#16a34a`. Theme switches update the existing chart signal. Keep the four
  overlapping cycling metrics in a separately labeled detail chart.
- Regional connection maps retain unfilled origin/destination outlines from the
  published routing geography. Initial framing includes the full destination
  polygons, not just the centers joined by the travel-time lines.
- Collection charts, interactive histograms and detail maps retain a persistent
  transparent ghost fullscreen control: subdued 16px icon, at least 44px touch
  target. A viewport-filling native dialog resizes the same live visualization;
  Escape/close restores its placement, page scroll and focus. Keep mobile safe
  areas, map gesture help and attribution available. Tour media dialogs remain
  centered against the visible viewport, including the reserved scrollbar gutter.
- Show complete product/narrative/metric explanations and source/license/date
  credits, removing only whitespace-normalized exact duplicates. Omit redundant
  single-metric selectors and repeated scope/unit captions. Preserve source
  fallback/deduplication and consistent credits in charts/exports; map credits
  remain available when WebGL fails. Municipality product fragments keep their
  sticky-header offset and navigate without remounting the page.

References: [data overview](../src/frontend/pages/data/index.vue),
[product matrix](../src/frontend/components/DataProductMatrix.vue),
[Vega chart](../src/frontend/components/VegaChart.vue),
[fullscreen wrapper](../src/frontend/components/VisualizationFullscreen.vue),
[architecture and SSR constraints](../PROJECT_DECISIONS.md#data-dashboard-ssr-and-publication-aware-reuse).

## Compact organisation avatars

- Use wrapping, left-aligned flex rows with small gaps; do not distribute avatars across equal-width columns.
- Keep member buttons a consistent compact width (`w-20`) with 40px avatars and small name labels: first name and last name each on their own line, truncated rather than broken mid-word, with the full name in the button title.
- Leadership buttons may use `w-28` to fit their role labels, but remain adjacent in their own wrapping row.

## Buttons and action audit

Use `CanonicalButton` with a relevant icon for prominent application actions. Customize its supported props and surrounding layout; keep its shared corners, borders, shadows and interaction styling intact.

Use `variant="outline"` for neutral-surface canonical buttons with themed borders and text; the default remains filled. Use `icon-size="lg"` for a 28px icon in a 48px-wide area when icons need more room. Municipality sidebar actions share a neutral-surface box and use these outline and large-icon props.

Canonical actions fit their container and wrap long labels on narrow screens. Keep labels complete rather than truncating translated calls to action.

The label-only action audit covers maintained frontend pages and components, including button-styled links. Commented-out markup and CMS administration controls are excluded.

| Actions                                                                                | Decision                                                                                                    |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Onboarding appointment booking                                                         | Canonical calendar action in `dark-green`; retain the booking overlay handler.                              |
| Municipality localteam card, statistics card and assessment callout                    | Canonical group/chart actions in `bright-green`, `dark` and `dark-green`, respectively.                     |
| Measure feedback                                                                       | Canonical message action in `blue`; resolve the existing route object to preserve encoded query parameters. |
| Both measure catalogue downloads                                                       | Single canonical anchors in `gray`, with download icons; never nest buttons inside links.                   |
| External tool links                                                                    | Canonical actions in `dark`, with open-window icons and external-link protections.                          |
| Statistics analysis actions                                                            | Retain canonical actions in `orange`; add scatter-plot/chart icons.                                         |
| Filters, tabs, pagination, search-result chips, map/chart controls and disclosures     | Retain compact controls whose shapes communicate their local interaction.                                   |
| Wahlcheck navigation, recovery, image download and link copy                           | Canonical actions with relevant icons; use supported yellow props for LocalZero.                            |
| Form submissions and compact partner-themed controls                                   | Retain their existing form and control designs.                                                             |
| Ordinary text links, clickable cards, footer utility links and compact editor controls | Retain their existing navigation or utility presentation.                                                   |
| Blökkli authored buttons                                                               | Retain outline, icon-position and hover options, editable labels and persisted authoring contracts.         |

In dark mode, canonical fills mix 65% accent with the theme surface. Their 1px inset edge mixes 80% rendered fill with 20% accent; hover outlines match the rendered fill. Keyboard focus uses 60% rendered fill with 40% white for a distinct visible outline. Filled-button icon/text dividers use soft off-white `--slk-text-inverse` in light mode and soft gray-white `--slk-text-muted` (`#b8c4cc`) in dark mode. At rest, outline-button dividers match the outline border through `--btn-edge` in both themes. Hover fills outline buttons with `--btn-ink`, with contrasting theme-surface text/icons and divider; only keyboard focus adds a focus ring. Outline hover fill, text/icons and divider transition in and out over 150ms with easing, matching the focus-ring timing. Reduced-motion preferences disable button and divider transitions. Resting divider colors remain independent of explicit button text-color overrides. Disabled buttons receive no hover emphasis.

## Search, catalogue and question controls

Keep the full title readable in narrow search and nearby cards. Wrap status
badges below long labels and allow compact data product covers to grow beyond
their 104 px minimum. Reserve the photo frame on catalogue cards, show the
sector icon while waiting or after a failed retry, and pace nearby photos.
Localize the v1.0 exercise criteria, verification and count with the exercise.
On Wahlcheck radios, arrow keys change selection within the question. Space
and pointer selection confirm it. Next remains available for explicit navigation.

## Contact form onboarding guidance

Require category selection before enabling the message fields. Existing-team
contact and update links prefill a localized inquiry and omit onboarding guidance.
Keep that intent with the team draft when switching categories.
When the combined localteam category is selected for onboarding, show a translated warning
immediately below the category selector. Offer the existing `/register_localteam`
route and a dark-green CanonicalButton calendar action, then invite joining inquiries
and technical registration questions. Other categories hide
this guidance. Keep the existing form layout and shared button styling.

The registration page keeps the centered form width, municipality search, selected
municipality map and rating summary. After lookup, a canonical action opens the
same contact fields for either joining or founding a localteam. Move keyboard
focus to the form heading on open. The join form shows a checked notification
checkbox with a disclosure of what is shared. The contact page still accepts
direct inquiries about localteams.

Personal onboarding opens `CalBookingFrame` lazily in `OnboardingDialog`, a native
modal dialog with a translated heading and close control, Escape support, focus
restoration and a 50% translucent theme backdrop. The popup keeps the contact form
state intact and introduces no motion. Reuse the existing calendar URL.

## Verification references and limits

For appearance changes, inspect both themes at narrow and desktop widths and
exercise the affected hover, keyboard-focus, overlay and reduced-motion states.
Compare with the rules above before replacing existing styles. Passing a page
load or typecheck does not establish visual equivalence. These are existing
coverage references, not a claim that they have passed in the current session:

| Design area                                                               | Existing regression reference                                                                                                                 | Coverage limit                                                                                                                                   |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Header/search tint, handoff, geometry, scroll reveal and compact timeline | `bin/test_suite/src/headerNavigation.browser.ts`; `municipalityDashboard.browser.ts`                                                          | Targeted browser assertions; real assets, devices and frame pacing still need visual review.                                                     |
| Gutters and width caps                                                    | `bin/test_suite/src/lib/pageLayout.ts`, invoked by `cssMigration.ts` and `flows/publicNavigationFlow.ts`                                      | Targeted geometry matrix; route-specific gaps are listed in the gutter inventory above.                                                          |
| Canonical buttons                                                         | `bin/test_suite/src/lib/canonicalButtons.ts`, invoked by `cssMigration.ts` and `flows/tourSeriesFlow.ts`; divider assertions in the tour flow | Partial automated coverage of filled styles, wrapping and theme dividers; outline transitions still require visual review.                       |
| Tour postcard replacement                                                 | `bin/test_suite/src/flows/tourSeriesFlow.ts`                                                                                                  | Targeted delayed-decode/station-switch regressions; artwork and dialog centering still need visual review.                                       |
| Data explorer and regional navigation                                     | `bin/test_suite/src/municipalityDashboard.browser.ts`; `regionNavigation.browser.ts`                                                          | Partial targeted coverage; newer chart SSR, theme continuity, axes and fullscreen details have manual-only acceptance recorded in `FEATURES.md`. |
| Election styling, logos, badges and organisation details                  | `bin/test_suite/src/wahlcheckTheme.ts`; `flows/jobsFlow.ts`; `uiFixes.test.ts`; `organisationFlower.test.ts`; `flows/publicNavigationFlow.ts` | Partial coverage; many exact visual choices remain manual-only. Consult the individual feature rows rather than assuming complete coverage.      |

`FEATURES.md` remains the canonical feature/coverage inventory; keep its exact
flow references and manual-only gaps current when these designs change.

Regional travel-time KPIs use inclusive upper bands at 20, 40, 60 and 90 minutes,
from dark green to red as travel time rises. KPI cards, collection tiles and the
threshold bar share this direction; missing values retain their neutral state.

## Privacy and notice interactions

- Explain the final confirmation step on both registration success screens.
  Studio opens a standalone review page before any workspace content. Keep
  each outstanding text and version next to its own unchecked control, with
  visible keyboard focus and a single confirmation action. Keep sign-out
  available. Newsletter choices belong in the unlocked agreements module.
  The website editor sign-in dialog links to Studio when confirmation is due.

- Keep the ordinary Wahlcheck result address free of answers. Copying the result
  link requires an explicit action and a disclosure that recipients can see the
  answers. Link-only social actions retain the general election link.
  Display a shared result temporarily, including links opened in the same tab.
  Clear the link contents from the address bar. Offer a return to the visitor’s
  own step and keep their answers and weights intact.
- Refresh restores the Wahlcheck stage, active question by ID, answers, skips
  and weights in the current tab. Restart clears that progress. Keep navigation
  state out of shared links and never count restoration as a new completion.
- Contact links update the category even on the contact page. Keep ordinary,
  localteam, privacy and notice drafts separate in memory. Clear declarations,
  contact exceptions and screenshot selections on category changes. Keep the
  notice location with its draft until reset or successful submission.
- The contact form keeps its standard controls and anti-abuse flow. Structured
  notices add a labelled location and good-faith declaration, an email
  alternative, and an inline case reference.
- Offer a single optional screenshot only for bugs and suggestions. Show the
  preview and a keyboard-accessible removal action, and clear the image
  whenever the category changes.
- Configured Plausible analytics runs automatically on eligible pages without
  a footer preference. External video blocks reserve their existing aspect
  ratio and wait for an explicit action before loading a provider.

## Local climate groups

Show the shared local group list inside the rated municipality's **Mitmachen**
accordion at both breakpoints. The accordion also opens for group links when
there is no contact text. Place the same list near the join or start-team action
for an unrated town and in the municipality-specific 404 when an exact area match
exists. Use compact, wrapping links with contained logos and visible names.
Keep a legible logo backing in dark mode and a visible keyboard focus outline.
Omit the list when there are no public groups. See the [link component](../src/frontend/components/LocalGroupLinks.vue).

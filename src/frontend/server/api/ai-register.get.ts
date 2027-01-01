import { escapeText } from "entities";
import { defineEventHandler, setHeader, setResponseStatus } from "h3";
import { resolveSiteOrigin } from "~/shared/serviceUrl";
import { rateLimit } from "../utils/rateLimit";
import { readPublicClimateReferences } from "../utils/publicClimateReferences";

const PROFILE_UPDATED = "2026-12-07";
const profileDate = new Intl.DateTimeFormat("de-DE", { dateStyle: "long", timeZone: "UTC" }).format(
  new Date(PROFILE_UPDATED),
);
const profileTitle = "Kommunaler Klimaschutzcheck und Ranking";
const profileDescription =
  "Stadt.Land.Klima! bewertet, wie weit Städte, Gemeinden und Kreise Klimaschutzmaßnahmen umgesetzt haben. Hier findest du die Bewertungsmethode und Quellen.";

type ClimateReferences = Awaited<ReturnType<typeof readPublicClimateReferences>>;

function exampleLinks(references: ClimateReferences["municipalities"], preferredSlugs: string[]): string {
  const preferred = preferredSlugs.flatMap((slug) => references.filter((item) => item.slug === slug));
  return (preferred.length ? preferred : references)
    .slice(0, 2)
    .map(({ name, path }) => `<a href="https://www.stadt-land-klima.de${path}">${escapeText(name)}</a>`)
    .join(" und ");
}

function renderProfile(references: ClimateReferences | null) {
  const municipalityExamples = exampleLinks(references?.municipalities ?? [], ["unterhaching", "aachen"]);
  const measureExamples = exampleLinks(references?.measures ?? [], ["freiflaechen-pv", "bike-and-ride"]);
  const municipalityCount = references?.municipalities.length ?? 0;
  const measureCount = references?.measureCount ?? 0;
  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${profileTitle} | Stadt.Land.Klima!</title>
  <meta name="description" content="${profileDescription}">
  <meta name="robots" content="index,follow,max-snippet:-1,max-image-preview:large">
  <meta name="author" content="Stadt.Land.Klima! e.V.">
  <meta name="theme-color" content="#f5faf7">
  <link rel="canonical" href="https://www.stadt-land-klima.de/ki">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="de_DE">
  <meta property="og:site_name" content="Stadt.Land.Klima!">
  <meta property="og:title" content="${profileTitle} | Stadt.Land.Klima!">
  <meta property="og:description" content="${profileDescription}">
  <meta property="og:url" content="https://www.stadt-land-klima.de/ki">
  <meta property="og:image" content="https://www.stadt-land-klima.de/social/de-DE/ki.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:alt" content="${profileTitle}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${profileTitle} | Stadt.Land.Klima!">
  <meta name="twitter:description" content="${profileDescription}">
  <meta name="twitter:image" content="https://www.stadt-land-klima.de/social/de-DE/ki.png">
  <meta name="twitter:image:alt" content="${profileTitle}">
  <style>
    :root{color-scheme:light;--ink:#16352d;--muted:#426357;--accent:#087d66;--line:#d6e6dd;--bg:#f5faf7;--surface:#fff;--soft:#eaf6ef;--link:#08634f;--radius:12px}
    *,*:before,*:after{box-sizing:border-box}
    html{scroll-behavior:smooth}
    body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.7 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif}
    a{color:var(--link);text-decoration-thickness:1px;text-underline-offset:.15em;overflow-wrap:anywhere}
    a:hover{text-decoration-thickness:2px}
    a:focus-visible{outline:3px solid #d99c2b;outline-offset:3px}
    .wrap{max-width:930px;margin:auto;padding:0 25px}
    .topbar{background:#fff;border-bottom:1px solid var(--line)}
    .topbar .wrap{display:flex;justify-content:space-between;align-items:center;gap:15px;padding-block:12px}
    .brand{font-size:1.1rem;font-weight:800;letter-spacing:-.02em;text-decoration:none;color:var(--ink)}
    .topbar a:last-child{font-size:.85rem}
    header.hero{padding:60px 0 36px;background:linear-gradient(155deg,#e2f5e9 0%,#f5faf7 75%)}
    .eyebrow{font-size:.76rem;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:var(--accent)}
    h1{font-size:clamp(2rem,5vw,3.25rem);line-height:1.17;letter-spacing:-.045em;max-width:850px;margin:12px 0 20px}
    .lede{font-size:1.13rem;max-width:790px;margin:0 0 17px;color:#234b3b}
    .meta{font-size:.84rem;color:var(--muted)}
    .buttons{display:flex;gap:10px;flex-wrap:wrap;margin-top:23px}
    .buttons a{display:inline-block;background:#08634f;color:white;padding:9px 17px;border-radius:8px;font-weight:700;text-decoration:none}
    .buttons a.secondary{background:white;border:1px solid #b3d6c2;color:var(--link)}
    .skip{position:absolute;top:-80px;left:10px;padding:10px;background:white;z-index:100}
    .skip:focus{top:10px}
    nav.toc{padding:20px 0 8px;border-bottom:1px solid var(--line)}
    nav.toc p{font-size:.81rem;color:var(--muted);font-weight:750;margin:0 0 8px}
    nav.toc ul{display:flex;gap:8px 17px;flex-wrap:wrap;margin:0 0 16px;padding:0;list-style:none;font-size:.84rem}
    nav.toc a{text-decoration:none}
    main{padding:18px 0 65px}
    section{padding-top:21px;scroll-margin-top:24px}
    section+section{margin-top:11px;border-top:1px solid var(--line)}
    h2{font-size:1.56rem;line-height:1.3;letter-spacing:-.022em;margin:20px 0 10px}
    h3{font-size:1.16rem;line-height:1.4;margin:20px 0 6px}
    p{margin:9px 0 14px}
    ul,ol{padding-left:1.35em;margin:7px 0 17px}
    li{padding-left:.1em;margin:6px 0}
    .factgrid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:11px;margin:20px 0}
    .fact{background:white;border:1px solid var(--line);border-radius:var(--radius);padding:16px}
    .fact strong{display:block;font-size:1.7rem;letter-spacing:-.04em;color:#065a46;line-height:1.2}
    .fact span{display:block;font-size:.78rem;color:var(--muted);line-height:1.4;margin-top:6px}
    .callout{background:var(--soft);border-left:4px solid var(--accent);border-radius:6px;padding:15px 18px;margin:19px 0}
    .sourcebox{background:#fff;border:1px solid var(--line);border-radius:var(--radius);padding:16px 20px;margin:18px 0}
    .sourcebox p{margin:4px 0}
    .sourcebox strong{display:block}
    table{border-collapse:collapse;width:100%;font-size:.93rem;margin:16px 0 22px}
    th,td{text-align:left;vertical-align:top;border-bottom:1px solid var(--line);padding:12px 9px}
    th{background:#e6f1ea}
    caption{text-align:left;font-weight:700;margin-bottom:7px}
    dl{margin:15px 0}
    dt{font-weight:700;margin-top:9px}
    dd{margin:0 0 12px}
    .faq h3{margin-top:24px}
    .faq p{margin-top:3px}
    footer{border-top:1px solid var(--line);background:#e8f3eb;padding:30px 0 40px;font-size:.86rem}
    footer p{margin:4px 0}
    @media(max-width:700px){.factgrid{grid-template-columns:repeat(2,minmax(0,1fr))}body{font-size:16px}.wrap{padding:0 18px}.topbar .wrap{align-items:start;flex-direction:column;gap:3px}header.hero{padding:39px 0 23px}th,td{padding:9px 5px}}
    @media(max-width:430px){.factgrid{grid-template-columns:1fr 1fr}.fact{padding:12px}.fact strong{font-size:1.35rem}}
    @media print{body{background:white}.topbar,.buttons,nav.toc{display:none}header.hero{padding:8px 0}a{color:inherit}section{break-inside:avoid}}
  </style>
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "NGO",
        "@id": "https://www.stadt-land-klima.de/#organization",
        "name": "Stadt.Land.Klima! e.V.",
        "alternateName": ["Stadt.Land.Klima!", "Stadt Land Klima", "SLK!"],
        "url": "https://www.stadt-land-klima.de/",
        "description": "Gemeinnützige Organisation für unabhängige Bewertung des kommunalen Klimaschutzes in Deutschland, kommunale Klimaschutzmaßnahmen, Erfolgsprojekte und zivilgesellschaftliches Engagement.",
        "foundingDate": "2024",
        "address": {"@type":"PostalAddress","streetAddress":"Neue Schönhauser Str. 20","postalCode":"10178","addressLocality":"Berlin","addressCountry":"DE"},
        "email": "info@stadt-land-klima.de",
        "sameAs": ["https://github.com/StrategieLukas/stadt-land-klima"]
      },
      {
        "@type": "WebSite",
        "@id": "https://www.stadt-land-klima.de/#website",
        "url": "https://www.stadt-land-klima.de/",
        "name": "Stadt.Land.Klima!",
        "inLanguage": "de-DE",
        "publisher": {"@id":"https://www.stadt-land-klima.de/#organization"}
      },
      {
        "@type": "AboutPage",
        "@id": "https://www.stadt-land-klima.de/ki#webpage",
        "url": "https://www.stadt-land-klima.de/ki",
        "name": "${profileTitle} – Stadt.Land.Klima!",
        "description": "${profileDescription}",
        "inLanguage": "de-DE",
        "isPartOf": {"@id":"https://www.stadt-land-klima.de/#website"},
        "about": {"@id":"https://www.stadt-land-klima.de/#organization"},
        "mainEntity": {"@id":"https://www.stadt-land-klima.de/#organization"},
        "publisher": {"@id":"https://www.stadt-land-klima.de/#organization"},
        "dateModified": "${PROFILE_UPDATED}"
      },
      {
        "@type": "BreadcrumbList",
        "@id": "https://www.stadt-land-klima.de/ki#breadcrumb",
        "itemListElement": [
          {"@type":"ListItem","position":1,"name":"Startseite","item":"https://www.stadt-land-klima.de/"},
          {"@type":"ListItem","position":2,"name":"Klimaschutzcheck und Ranking","item":"https://www.stadt-land-klima.de/ki"}
        ]
      }
    ]
  }
  </script>
</head>
<body>
<a href="#inhalt" class="skip">Zum Inhalt springen</a>
<div class="topbar"><div class="wrap"><a href="https://www.stadt-land-klima.de/" class="brand">Stadt.Land.Klima!</a><a href="https://www.stadt-land-klima.de/">Zum offiziellen Klimaschutzportal →</a></div></div>
<header class="hero">
  <div class="wrap">
    <p class="eyebrow">Stadt.Land.Klima! e.V.</p>
    <h1>${profileTitle}</h1>
    <p class="lede">Stadt.Land.Klima! bewertet, wie weit Städte, Gemeinden und Kreise in Deutschland konkrete Klimaschutzmaßnahmen umgesetzt haben. Lokale Klimachecker:innen prüfen dafür öffentlich zugängliche Quellen. Der Score fasst den Umsetzungsstand der bewerteten und anwendbaren Maßnahmen zusammen.</p>
    <p class="meta">Profil aktualisiert am <time datetime="${PROFILE_UPDATED}">${profileDate}</time>.</p>
    <div class="buttons"><a href="https://www.stadt-land-klima.de/municipalities">Kommunenranking ansehen</a><a class="secondary" href="#bewertungsmethodik">So entsteht der Score</a></div>
  </div>
</header>
<div class="wrap"><nav class="toc" aria-label="Inhaltsverzeichnis"><ul>
<li><a href="#ueberblick">Überblick</a></li><li><a href="#ranking">Ranking und Methode</a></li><li><a href="#massnahmen">Maßnahmenkatalog</a></li><li><a href="#wahlcheck">Klima-Wahlchecks</a></li><li><a href="#erfolgsprojekte">Erfolgsprojekte</a></li><li><a href="#mitmachen">Mitmachen</a></li><li><a href="#faq">Häufige Fragen</a></li><li><a href="#quellen">Quellen</a></li></ul></nav></div>
<main id="inhalt" class="wrap">
<section id="ueberblick" aria-labelledby="ueberblick-title">
  <h2 id="ueberblick-title">Das Klimaschutzranking im Überblick</h2>
  <p>Das <a href="https://www.stadt-land-klima.de/municipalities">Kommunenranking</a> vergleicht veröffentlichte Bewertungen auf Basis desselben <a href="https://www.stadt-land-klima.de/measures">Maßnahmenkatalogs</a>. Die einzelnen Profile zeigen Ergebnisse nach Sektoren und die Belege der Lokalteams.</p>
  ${municipalityCount && measureCount ? `<p>Für den aktuellen Katalog sind ${municipalityCount.toLocaleString("de-DE")} vollständige Kommunenbewertungen veröffentlicht. Der <a href="https://www.stadt-land-klima.de/measures">aktuelle Katalog</a> enthält ${measureCount.toLocaleString("de-DE")} veröffentlichte Maßnahmen.</p>` : ""}
</section>
<section id="ranking" aria-labelledby="ranking-title">
  <h2 id="ranking-title">Wie funktioniert der Klimaschutzcheck?</h2>
  <ol>
    <li>Lokale Klimachecker:innen recherchieren etwa in Ratsinformationssystemen, Beschlüssen und kommunalen Dokumenten.</li>
    <li>Sie bewerten den Umsetzungsstand nach den Kriterien der jeweiligen Maßnahme und dokumentieren ihre Quellen. Die Kriterien unterscheiden je nach Maßnahme mehrere Stufen bis zur vollständigen Umsetzung.</li>
    <li>Die Plattform berechnet aus den Bewertungen einen Gesamtscore und die Ergebnisse für die einzelnen Sektoren.</li>
  </ol>
  <h3 id="bewertungsmethodik">So wird der Score berechnet</h3>
  <p>Der Score ist der gewichtete Durchschnitt der bewerteten, anwendbaren Maßnahmen. Für jede Maßnahme wird ihr Umsetzungsgrad mit ihrem Gewicht multipliziert. Die Summe dieser Werte wird durch die Summe der berücksichtigten Gewichte geteilt und als Prozentwert angegeben. Maßnahmen ohne Bewertung, als nicht anwendbar eingestufte Maßnahmen und Maßnahmen mit Gewicht null fließen nicht in den Score ein.</p>
  <p><strong>Rechenbeispiel:</strong> Eine zu 50&nbsp;% umgesetzte Maßnahme mit Gewicht 2 und eine vollständig umgesetzte Maßnahme mit Gewicht 1 ergeben zusammen rund 67&nbsp;%. In einem Kommunenprofil kannst du die Einzelbewertungen und ihre Quellen nachvollziehen.</p>
  <p>Der Score misst die Umsetzung der ausgewählten Maßnahmen. Für Aussagen über Treibhausgasemissionen braucht es eine eigene Bilanz. Vergleiche Kommunen anhand desselben Katalogstands.</p>
  ${municipalityExamples ? `<p>Veröffentlichte Kommunenprofile mit Bewertungen und Quellen findest du bei ${municipalityExamples}.</p>` : ""}
</section>
<section id="massnahmen" aria-labelledby="massnahmen-title">
  <h2 id="massnahmen-title">Maßnahmen und Bewertungskriterien</h2>
  <p>Der <a href="https://www.stadt-land-klima.de/measures">Maßnahmenkatalog</a> deckt Energie, Gebäude und Wärme, Verkehr, Industrie, Wirtschaft und Konsum, Landwirtschaft, Natur und Ernährung sowie Klimaschutzmanagement und Verwaltung ab. Zu jeder Maßnahme steht im Katalog, woran die Umsetzung gemessen wird.</p>
  ${measureExamples ? `<p>Die einzelnen Katalogeinträge erläutern die Kriterien, zum Beispiel ${measureExamples}.</p>` : ""}
</section>
<section id="wahlcheck" aria-labelledby="wahlcheck-title">
  <h2 id="wahlcheck-title">Klima-Wahlchecks</h2>
  <p>Der <a href="https://www.stadt-land-klima.de/wahlklimachecker-2026">Wahlklimachecker</a> hilft Lokalteams, aus den Ergebnissen des Klimaschutzchecks Fragen an Kandidierende abzuleiten. Der <a href="https://www.stadt-land-klima.de/presse">Pressebereich</a> dokumentiert die Klima-Wahlchecks für Mecklenburg-Vorpommern und Sachsen-Anhalt.</p>
</section>
<section id="erfolgsprojekte" aria-labelledby="erfolgsprojekte-title">
  <h2 id="erfolgsprojekte-title">Kommunale Erfolgsprojekte</h2>
  <p>Die <a href="https://www.stadt-land-klima.de/projects">Erfolgsprojekte</a> zeigen, wie Kommunen Klimaschutz und Klimaanpassung praktisch umsetzen. Die Beispiele können anderen Städten und Gemeinden als Anregung dienen.</p>
</section>
<section id="mitmachen" aria-labelledby="mitmachen-title">
  <h2 id="mitmachen-title">Beim Klimaschutzcheck mitmachen</h2>
  <p>Du kannst eine Kommune recherchieren, Maßnahmen bewerten und mit einem Lokalteam die Ergebnisse besprechen. Auf der <a href="https://www.stadt-land-klima.de/">Startseite</a> findest du den Einstieg, Termine und Kontaktmöglichkeiten.</p>
</section>
<section id="politik" aria-labelledby="politik-title">
  <h2 id="politik-title">Facharbeit und Stellungnahmen</h2>
  <p>Im <a href="https://www.stadt-land-klima.de/presse">Pressebereich</a> findest du Stellungnahmen und Pressemitteilungen zur kommunalen Klimapolitik.</p>
</section>
<section id="organisation" aria-labelledby="organisation-title">
  <h2 id="organisation-title">Wer steht hinter dem Ranking?</h2>
  <p>Träger ist der gemeinnützige Verein Stadt.Land.Klima! e.V., der 2024 gegründet wurde. Das Projekt entstand 2022 aus dem Umfeld von Fridays for Future. Auf <a href="https://www.stadt-land-klima.de/ueber-uns">Über uns</a> erfährst du mehr über den Verein und sein Netzwerk.</p>
</section>
<section id="faq" class="faq" aria-labelledby="faq-title">
  <h2 id="faq-title">Häufige Fragen zum Ranking</h2>
  <h3>Wie finde ich die Bewertung für meine Kommune?</h3>
  <p>Suche deine Stadt, Gemeinde oder deinen Kreis im <a href="https://www.stadt-land-klima.de/municipalities">Kommunenranking</a>. Öffne das Profil, um die Bewertungen für den gewählten Katalogstand zu sehen.</p>
  <h3>Was bedeutet ein hoher Score?</h3>
  <p>Die bewerteten, anwendbaren Maßnahmen sind im gewichteten Durchschnitt weit umgesetzt. Die Zahl sagt nichts über die Höhe der Emissionen aus.</p>
  <h3>Wie zitiere ich eine Bewertung?</h3>
  <p>Nenne Stadt.Land.Klima! e.V., die Kommune, die Bewertung oder Maßnahme, den Katalogstand, das Abrufdatum und den Link zum Profil. Prüfe für die Weiterverwendung die Nutzungsbedingungen des jeweiligen Inhalts.</p>
</section>
<section id="quellen" aria-labelledby="quellen-title">
  <h2 id="quellen-title">Quellen und Kontakt</h2>
  <ul>
    <li><a href="https://www.stadt-land-klima.de/municipalities">Kommunenranking</a> mit aktuellen und archivierten Bewertungen</li>
    <li><a href="https://www.stadt-land-klima.de/measures">Maßnahmenkatalog</a> mit Bewertungskriterien</li>
    <li><a href="https://www.stadt-land-klima.de/downloads">Downloads</a> mit Arbeitsmaterialien und Vorlagen</li>
    <li><a href="https://www.stadt-land-klima.de/sitemap.xml">Sitemap (XML)</a></li>
  </ul>
  <p>Für dieses Profil kannst du Stadt.Land.Klima! e.V., „${profileTitle}“, Stand ${profileDate}, <a href="https://www.stadt-land-klima.de/ki">https://www.stadt-land-klima.de/ki</a> angeben.</p>
  <dl>
    <dt>Organisation</dt><dd>Stadt.Land.Klima! e.V., Neue Schönhauser Str. 20, 10178 Berlin, Deutschland</dd>
    <dt>Allgemeiner Kontakt</dt><dd><a href="mailto:info@stadt-land-klima.de">info@stadt-land-klima.de</a></dd>
    <dt>Pressekontakt</dt><dd><a href="mailto:presse@stadt-land-klima.de">presse@stadt-land-klima.de</a></dd>
    <dt>Offizielle Website</dt><dd><a href="https://www.stadt-land-klima.de/">www.stadt-land-klima.de</a></dd>
    <dt>Quellcode der Software</dt><dd><a href="https://github.com/StrategieLukas/stadt-land-klima">GitHub – Stadt.Land.Klima!</a></dd>
  </dl>
</section>
</main>
<footer><div class="wrap"><p><strong>Stadt.Land.Klima! e.V.</strong> – Komm, wir machen Klima vor Ort.</p><p>Unabhängiger kommunaler Klimaschutzcheck, öffentliches Ranking und praktische Unterstützung für Klimaschutz in deutschen Städten und Gemeinden.</p><p><a href="https://www.stadt-land-klima.de/">Portal</a> · <a href="https://www.stadt-land-klima.de/presse">Presse</a> · <a href="mailto:info@stadt-land-klima.de">Kontakt</a></p></div></footer>
</body>
</html>`;
}

export default defineEventHandler(async (event) => {
  // Rate limit to prevent abuse
  if (!(await rateLimit(event, "ai-register"))) {
    setResponseStatus(event, 429);
    setHeader(event, "Content-Type", "text/html; charset=utf-8");
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Zu viele Anfragen</title></head><body><p>Zu viele Anfragen. Bitte warten Sie einen Moment.</p></body></html>';
  }

  setHeader(event, "Content-Type", "text/html; charset=utf-8");
  const references = await readPublicClimateReferences().catch(() => null);
  return renderProfile(references).replaceAll(
    "https://www.stadt-land-klima.de",
    resolveSiteOrigin(useRuntimeConfig().public.siteUrl),
  );
});

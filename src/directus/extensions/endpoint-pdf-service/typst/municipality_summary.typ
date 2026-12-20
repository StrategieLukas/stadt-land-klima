#import "visualization/category_comparison.typ": comparison
#import "visualization/sector_details.typ": details
#import "visualization/municipality_overview.typ" as item_ranking
#import "visualization/footer.typ"
#import "visualization/header.typ"
#import "visualization/utils.typ" as util
#import "visualization/progress_bar.typ" as progress_bar
#import "visualization/overview_table.typ"
#import "visualization/rated_measures_table.typ"


#let municipalityScore = json(sys.inputs.municipalityScore)
#let rating_measures = json(sys.inputs.measures)

#set document(title: "Stadt.Land.Klima – Bewertung " + municipalityScore.municipality.name + " (" + municipalityScore.catalog_version.name + ")")

#let unit = 0.75em;

#set text(
  font: "Roboto",
  hyphenate: true,
  lang: "de",
  overhang: false,
  size: 12pt,
)

#let is_major_city = if municipalityScore.municipality.municipality_type == "big_city" { true } else if municipalityScore.municipality.municipality_type == "small_city" { false } else { none }
#set page(
  paper: "a4",
  header: header.header(is_major_city: is_major_city),
  header-ascent: 100% - 2em,
  footer: footer.footer(),
  footer-descent: 100% - 1.5em,
  margin: (x: 9mm, top:20mm, bottom:10mm),
);

#v(unit)
#align(center, box(width: 70%, item_ranking.item_ranking(municipalityScore, unit, true, true)))
#comparison(municipalityScore)
#if municipalityScore.municipality.overall_status_comment != none {
  set text(size: 10pt)
  strong("Anmerkungen & Aktuelles zur Bewertung")
  parbreak()
  text(municipalityScore.municipality.overall_status_comment)
}

// SECOND PAGE

#pagebreak()

#{
  show table.cell: set text(size: 8pt)
  grid(
    columns: (33%, 67%),
    align: center + horizon,
    scale(
      x: 50%, y: 50%, origin: top + left, reflow: true,
      item_ranking.item_ranking(municipalityScore, unit, false, false)
    ),
    overview_table.draw_overview_table(municipalityScore, rating_measures)
  )
}


#{
  show table.cell: set text(size: 8pt)
  rated_measures_table.draw_measures_table(rating_measures)
}

#if sys.inputs.at("includeSectors", default: "false") == "true" {
  details(municipalityScore, rating_measures)
}

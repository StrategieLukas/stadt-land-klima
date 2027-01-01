#import "utils.typ" as colors

#let decimal(n) = str(calc.round(n, digits: 1)).replace(".", ",")

#let indicator(value) = if value == none { "–" } else { str(value) }

#let sector-page(name, sector, ratings) = {
  if ratings.len() == 0 { return }
  pagebreak()
  let ink = rgb("#101820")
  set text(size: 11pt, fill: ink)
  let applicable = ratings.filter(row => row.applicable and row.rating != none)
  let share = sector.at("share", default: none)
  let description = sector.at("description", default: "")
  grid(
    columns: (auto, 1fr), column-gutter: 12pt, align: horizon,
    if sector.icon != none { image(bytes(sector.icon), format: "svg", width: 44pt) },
    [
      #text(size: 11pt, name)
      #linebreak()
      #text(size: 20pt, weight: "bold", sector.title)
    ],
  )
  v(12pt)
  grid(
    columns: (1fr, auto), column-gutter: 15pt, align: horizon,
    rect(width: 100%, height: 12pt, fill: rgb("#e1e6e9"), inset: 0pt, stroke: none,
      rect(width: sector.score * 1%, height: 12pt, fill: colors.select_color_from_range(sector.score), stroke: none)),
    text(size: 14pt, weight: "bold", [#decimal(sector.score) von 100 Punkten]),
  )
  v(4pt)
  [#(applicable.len()) von #(ratings.len()) Maßnahmen bewertet]
  if share != none [#h(12pt)·#h(12pt)#decimal(share) % Gewicht in der Gesamtbewertung]
  if description != "" {
    v(6pt)
    block(width: 100%, inset: 10pt, fill: rgb("#f2f4f5"), text(description))
  }
  v(12pt)
  text(size: 15pt, weight: "bold", "Maßnahmen im Detail")
  if ratings.any(row => row.at("url", default: none) != none) {
    parbreak()
    [Über die verlinkten Maßnahmen gelangst du zu den Begründungen und Quellen.]
  }
  parbreak()
  text(size: 9pt, [Die Werte von 0 bis 5 beschreiben die Maßnahme. Ein Strich steht für eine fehlende Angabe.
    Die Bewertung rechts zeigt, wie weit die Kommune die Maßnahme umgesetzt hat.])
  v(6pt)
  table(
    columns: (auto, 1fr, 24pt, 118pt),
    align: horizon, inset: (x: 6pt, y: 4pt),
    stroke: (x: none, top: none, bottom: 1.2pt + white),
    table.header(
      [*ID*], [*Maßnahme*], table.cell(colspan: 2)[*Bewertung*],
    ),
    ..ratings.sorted(key: row => (if row.applicable and row.rating != none { -row.rating } else { 1 }, lower(row.measure.measure_id))).map(row => {
      let rating = if row.applicable { row.rating }
      let url = row.at("url", default: none)
      let tint = colors.select_color_from_range(rating, factor: 100).lighten(81%)
      (
        row.measure.measure_id,
        block(breakable: false, {
          let measure = row.measure
          if url != none { link(url, underline(offset: 2pt, stroke: 0.4pt, measure.name)) } else { measure.name }
          linebreak()
          text(size: 9pt, [
            Klima #indicator(measure.impact) · Soziale Wirkung #indicator(measure.at("social_impact", default: none))
            · Kontroverse #indicator(measure.feasibility_political) · Kosten #indicator(measure.feasibility_economical)
          ])
        }),
        image(colors.select_pin_from_range(rating), height: 14pt),
        if row.applicable and rating == none { "noch nicht bewertet" } else { colors.select_label_from_range(rating) },
      ).map(cell => table.cell(fill: tint, cell))
    }).flatten()
  )
}

#let details(score, measures) = {
  let sectors = score.sectors.sorted(key: sector => if sector.report_sort == none { 99999 } else { sector.report_sort })
  for sector in sectors {
    sector-page(score.municipality.name, sector, measures.at(sector.id, default: ()))
  }
}

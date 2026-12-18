#import "utils.typ" as colors

#let sector-page(name, sector, ratings) = {
  if ratings.len() == 0 { return }
  pagebreak()
  set text(size: 11pt, fill: rgb("#101820"))
  let applicable = ratings.filter(row => row.applicable and row.rating != none)
  let score = str(calc.round(sector.score, digits: 1)).replace(".", ",")
  grid(
    columns: (auto, 1fr, auto), column-gutter: 10pt, align: horizon,
    if sector.icon != none { image(bytes(sector.icon), format: "svg", width: 35pt) },
    [#text(size: 12pt, name) #linebreak() #text(size: 20pt, weight: "bold", sector.title)],
    text(size: 16pt, weight: "bold", [#score von 100 Punkten]),
  )
  v(8pt)
  [#(applicable.len()) von #(ratings.len()) Maßnahmen bewertet]
  v(8pt)
  table(
    columns: (auto, 1fr, 24pt, 120pt),
    align: horizon, inset: (x: 5pt, y: 6pt),
    stroke: (x: none, top: none, bottom: 0.6pt + rgb("#d5dce0")),
    table.header(
      [*ID*], [*Maßnahme*], table.cell(colspan: 2)[*Bewertung*],
    ),
    ..ratings.sorted(key: row => lower(row.measure.measure_id)).map(row => {
      let rating = if row.applicable { row.rating }
      (
        row.measure.measure_id, row.measure.name,
        image(colors.select_pin_from_range(rating), height: 12pt),
        if row.applicable and rating == none { "noch nicht bewertet" } else { colors.select_label_from_range(rating) },
      )
    }).flatten()
  )
}

#let details(score, measures) = {
  let sectors = score.sectors.sorted(key: sector => if sector.report_sort == none { 99999 } else { sector.report_sort })
  for sector in sectors {
    sector-page(score.municipality.name, sector, measures.at(sector.id, default: ()))
  }
}

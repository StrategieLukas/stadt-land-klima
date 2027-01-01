#import "utils.typ" as colors

#let comparison(score) = {
  let group = score.at("comparison", default: none)
  if group == none { return }
  let category = if group.category == "big_city" {
    "Großstädte ab 100.000 Einwohner:innen"
  } else {
    "Städte und Gemeinden unter 100.000 Einwohner:innen"
  }
  let ink = rgb("#101820")
  let tint = colors.slk_light_green.lighten(80%)
  block(width: 100%, breakable: false, above: 7pt, below: 6pt)[
    #set text(size: 10pt, fill: ink)
    #grid(columns: (1fr, auto), column-gutter: 12pt,
      text(size: 14pt, weight: "bold", "Vergleich innerhalb der Größenklasse"),
      text(size: 14pt, weight: "bold", [Platz #group.rank von #group.total]),
    )
    #v(3pt)
    #strong(score.municipality.name) · #category #if score.rank != none [· Gesamtplatz #score.rank über alle Größenklassen]
    #linebreak()
    #text(size: 9pt, [Die Tabelle zeigt die Spitzengruppe und den Vergleich mit den nächsten Plätzen.])
    #v(4pt)
    #table(
      columns: (40pt, 1fr, 34%, 57pt),
      align: (center + horizon, left + horizon, left + horizon, right + horizon),
      stroke: none, inset: (x: 6pt, y: 2pt),
      table.header(
        ..("Platz", "Kommune", "Bewertung", "Punkte").map(label =>
          table.cell(fill: rgb("#e9edf0"), text(weight: "bold", label)))
      ),
      ..group.rows.map(row => {
        let color = colors.select_color_from_range(row.score)
        let cells = if row.gap { (table.cell(colspan: 4, align: center, inset: 0pt)[…],) } else { () }
        let bar = rect(width: 100%, fill: rgb("#e1e6e9"), inset: 0pt, stroke: none,
          rect(width: row.score * 1%, height: 7pt, fill: color, stroke: none))
        cells + (
          str(row.rank), row.name, bar, str(calc.round(row.score, digits: 1)).replace(".", ",")
        ).map(value => table.cell(
          fill: if row.current { tint },
          if row.current { strong(value) } else { value },
        ))
      }).flatten()
    )
  ]
}

#import "utils.typ" as util

#let star_generator(num_of_stars) = {
  if num_of_stars == none { return [–] }
  let num = int(num_of_stars)
  if num == 0 { return [0] }
  text(size: 1.15em, "★" * num)
}

#let table_pin(rating) = table.cell(
  fill: white,
  inset: (y: 1.2pt),
  align: center + horizon,
  image(util.select_pin_from_range(rating), height: 9.5pt)
)

#let legend = grid(
  columns: (auto,) * 6,
  column-gutter: 9pt,
  align: center + horizon,
  ..(0, 0.25, 0.5, 0.75, 1, none).map(value => stack(
    dir: ttb, spacing: 2pt,
    image(util.select_pin_from_range(value), height: 17pt),
    text(size: 8pt, util.select_label_from_range(value)),
  )),
)

#let draw_measures_table(rating_measures) = {
  let color_gray = rgb("#EDEDED")
  show table.cell.where(y: 1): strong
  show table.cell.where(y: 1): set text(size: 9pt)
  set table(
    fill: (x, y) =>
      if y == 1{ color_gray },

  )

  let rating_table_data = ()

  for sector in rating_measures.keys(){
    let sector_measures = rating_measures.at(sector)
    for measure in sector_measures{
      measure.insert("sortable_rating", 0)
      if not measure.applicable or measure.rating == none {
        measure.rating = none
        measure.sortable_rating = 1     // 1 to reverse sorting order
      }else{
        measure.sortable_rating = -float(measure.rating) // *(-1) to reverse sorting order
      }
      rating_table_data.push(measure)
    }
  }
  rating_table_data = rating_table_data.flatten().sorted(key: it => (it.sortable_rating, lower(it.measure.measure_id)))

  table(
    columns: (0.5cm, 1.4cm, 1fr, 1.8cm, 2.4cm, 2cm, 1.8cm),
    stroke: white + 1.4pt,
    inset: (x: 2pt, y: 1.6pt),
    align: horizon,
    table.header(
      table.cell(colspan: 3, inset: (y: 4pt), legend),
      ..("impact", "team", "politics", "invest").map(icon =>
        align(center + horizon, image("../slk_resources/icon_" + icon + ".svg", height: 23pt))),
      [], [ID], [Maßnahme], [Klima], [Soziale Wirkung], [Kontroverse], [Kosten],
    ),

    ..for (rating, measure, applicable) in rating_table_data{
        let table_row_color = util.select_color_from_range(rating, factor : 100).transparentize(80%)

        (
          table_pin(rating),
          (
            measure.measure_id,
            measure.name,
            star_generator(measure.impact),
            star_generator(measure.at("social_impact", default: none)),
            star_generator(measure.feasibility_political),
            star_generator(measure.feasibility_economical)
          ).map(cell => table.cell(fill: table_row_color)[
             #text(size: 9pt)[#cell]
           ])
        ).flatten()
    }
  )
}


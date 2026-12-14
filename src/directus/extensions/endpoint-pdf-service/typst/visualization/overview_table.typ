#import "progress_bar.typ" as progress_bar
#import "rating_bars.typ"

#let progress_bar_height = 0.7em

#let draw_overview_table(municipalityScore, sorted_measures) = {
  let sectors = municipalityScore.at("sectors", default: ()).sorted(key: sector => if sector.report_sort == none { 99999 } else { sector.report_sort })
  let rows = sectors.map(sector => (
    if sector.icon != none { image(bytes(sector.icon), format: "svg", width: 100%) } else { [] },
    strong(text(sector.report_title)),
    progress_bar.draw_progress_bar(sector.score, progress_bar_height),
    rating_bars.draw_rating_bars(sorted_measures.at(sector.id, default: ()), progress_bar_height),
  ))
  if rows.len() > 0 {
    table(
      columns: (1cm, auto, 3.1cm, 3.5cm),
      row-gutter: -0.5em,
      stroke: none,
      align: left+horizon,
      table.header([], [*Sektoren*], [*Bewertung der Sektoren*], [*Bewertung der Maßnahmen*]),
      ..rows.flatten(),
    )
  }
}

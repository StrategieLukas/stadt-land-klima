#import "utils.typ"
#import "progress_bar.typ"
#import "circular_barplot.typ"
#import "@preview/rustycure:0.1.0": qr-code

#let Pin = read("/slk_resources/Pin.svg")

#let item_ranking(
    municipalityScore,
    unit,
    show_qr_code,
    show_border,
  ) = [
  #let progress = municipalityScore.score_total
  #let ranking = municipalityScore.rank
  #let color = utils.select_color_from_range(progress);
  #let Pin_colored = Pin.replace("currentColor", color.to-hex())
  #let assessed = municipalityScore.at("assessedAt", default: none)

  #show link: set text(fill: blue, size: 1.0*unit)
  #show link: underline

  #let rect_color = color

  #if not show_border{
    rect_color = white
  }
  #set rect(
    inset: 1.3*unit,
    stroke: 1pt + rect_color,
    width: 100%
  )

  #let heading_size = 4*unit

  // Outer Rectangle
  #rect()[
    // Header with Ranking and Place Name
    #align(left)[
    #grid(
      columns: (6*unit, auto),
      rows: auto,
      gutter: 1*unit,
      align: (center + top, left + top),
      [
        // Pin with Ranking
        #place(
          center + top,
          dy: 1*unit,
          image(
            bytes(Pin_colored),
            width: 100%,
            height: auto,
            alt: "Pin",
            fit: "contain",
          ),
        )
        // Centre the rank inside the pin even when it has multiple digits.
        #let digits = str(ranking)
        #place(center + top, dy: 2.1 * unit,
          circle(radius: 1.6 * unit, fill: white, inset: 0pt,
            align(center + horizon, text(digits, weight: "bold", size: calc.min(2.4, 4.8 / digits.len()) * unit))))

      ],
      [
      #context[
        // Municipality, State and Progress Bar
        #grid(
          columns: auto,
          rows: (auto, auto, auto),
          gutter: 1*unit,
          text(utils.fill-height-with-text(municipalityScore.municipality.name, max: heading_size), weight: "bold"),
          text(municipalityScore.municipality.state, size: 1.2*unit, fill: gray),
          v(unit/2),
          box(width: 28*unit, progress_bar.draw_progress_bar(progress, unit, scale_text : true)),
        )
      ]
      ],
    )
    ]
    // Spacer
    #v(2*unit)

    #align(center, circular_barplot.draw(municipalityScore, unit: if show_qr_code { 0.1 * unit } else { 0.086 * unit }))
    #v(unit)

    #let updated = if assessed != none {
      text("Zuletzt bewertet am " + assessed.date + " um " + assessed.time, size: 1.2*unit)
    }
    #if show_qr_code {
      let url = municipalityScore.at("assessmentUrl", default: "https://www.stadt-land-klima.de/municipalities/" + municipalityScore.municipality.slug)
      grid(
        columns: (1fr, 6*unit),
        column-gutter: 1.5*unit,
        align: center + horizon,
        [#if updated != none { updated; parbreak() }#link(url)],
        qr-code(url, width: 6*unit, height: auto, alt: url, quiet-zone: false),
      )
    } else if updated != none {
      align(center, updated)
    }
  ]
]

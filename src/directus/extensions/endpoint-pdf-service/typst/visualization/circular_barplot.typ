#import "utils.typ" as colors

// The chart occupies the middle 58% of the same 320-unit canvas as RingPolar.
#let chart-radius = 92.8
#let draw_slice(score, position, num_slices, unit) = [
  #let value = calc.round(float(score), digits: 1)
  #let color = colors.select_color_from_range(value)
  #let radius = chart-radius * calc.sqrt(value / 100)
  // Split wide angles so the same cubic approximation works for one or two sectors.
  #let segments = int(calc.ceil(4 / num_slices));
  #let segment_count = num_slices * segments;
  #for segment in range(segments) [
    #let segment_index = position * segments + segment;
    #let arc_0 = segment_index * 2 * calc.pi / segment_count;
    #let arc_3 = (segment_index + 1) * 2 * calc.pi / segment_count;
    #let p0_x = (radius * calc.sin(arc_0)) * unit;
    #let p0_y = (-radius * calc.cos(arc_0)) * unit;
    #let p3_x = (radius * calc.sin(arc_3)) * unit;
    #let p3_y = (-radius * calc.cos(arc_3)) * unit;

    #let dist = radius * 4/3 * calc.tan(calc.pi / (2 * segment_count));
    #let p1_x = p0_x + dist * calc.sin(arc_0 + calc.pi / 2) * unit;
    #let p1_y = p0_y - dist * calc.cos(arc_0 + calc.pi / 2) * unit;
    #let p2_x = p3_x - dist * calc.sin(arc_3 + calc.pi / 2) * unit;
    #let p2_y = p3_y + dist * calc.cos(arc_3 + calc.pi / 2) * unit;

    #place(top + left, dx: 160 * unit, dy: 160 * unit,
      curve(
        fill: color,
        stroke: none,
        curve.move((0 * unit, 0 * unit), relative: false),
        curve.line((p0_x, p0_y), relative: false),
        curve.cubic((p1_x, p1_y), (p2_x, p2_y), (p3_x, p3_y), relative: false),
        curve.line((0 * unit, 0 * unit), relative: false),
      )
    )
  ]
]

#let draw-label(sector, unit) = context {
  let unit = unit.to-absolute()
  let slot = sector.ring
  let icon = slot.icon
  let artwork = if sector.outline != none { bytes(sector.outline) }
    else if sector.icon != none { bytes(sector.icon) }
  if artwork != none {
    place(top + left, dx: icon.x * unit, dy: icon.y * unit,
      image(artwork, format: "svg", width: icon.size * unit, height: icon.size * unit, alt: sector.title))
  }
  set text(font: "Roboto", fill: rgb("#101820"), size: 12 * slot.scale * unit,
    hyphenate: false, top-edge: "bounds", bottom-edge: "baseline")
  for (i, label) in slot.lines.enumerate() {
    if label.trim() == "" { continue }
    let line = box(text(label))
    let size = measure(line)
    let available = if "widths" in slot { slot.widths.at(i) * unit } else { 60 * unit }
    let factor = calc.min(1, available / calc.max(0.01pt, size.width))
    let shift = (start: 0, middle: 0.5, end: 1).at(slot.anchor)
    place(top + left,
      dx: (slot.x + i * slot.at("stepX", default: 0)) * unit - shift * size.width * factor,
      dy: (slot.y + i * 15 * slot.scale) * unit - size.height * factor,
      scale(x: factor * 100%, y: factor * 100%, origin: top + left, line))
  }
}

#let draw(municipalityScore, unit: 1pt) = {
  let sectors = municipalityScore.at("sectors", default: ())
  let count = sectors.len()
  if count == 0 { return }
  box(height: 320 * unit, width: 320 * unit, {
    place(center + horizon, circle(radius: 126.4 * unit, stroke: 67.2 * unit + rgb("#e5e7eb")))
    for (i, sector) in sectors.enumerate() {
      draw_slice(sector.score, i, count, unit)
    }
    for (i, sector) in sectors.enumerate() {
      let angle = i * 2 * calc.pi / count
      place(top + left, dx: 160 * unit, dy: 160 * unit,
        line(stroke: 0.85 * unit + rgb("#969696"),
          end: (chart-radius * calc.sin(angle) * unit, -chart-radius * calc.cos(angle) * unit)))
      draw-label(sector, unit)
    }
  })
}

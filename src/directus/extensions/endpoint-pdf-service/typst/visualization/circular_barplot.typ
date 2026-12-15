#import "utils.typ" as colors

/// 100²*pi = a
/// x²*pi = a*(val/100)
/// => x = sqrt(100*val)
#let scale(value, area_scale: false) = (
  if area_scale {
    calc.sqrt(100 * value)
  } else {
    value
  }
)

#let draw_slice(value,
                position,
                num_slices,
                img_height,
                img_width,
                unit,
                area_scale: true
               ) = [
  #let value = float(value);
  #let color = colors.select_color_from_range(value);
  #let radius = scale(value, area_scale: area_scale);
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

    #place(dx: img_width * 0.5 * unit, dy: img_height * 0.5 * unit,
      curve(
        fill: color,
        stroke: color,
        curve.move((0 * unit, 0 * unit), relative: false),
        curve.line((p0_x, p0_y), relative: false),
        curve.cubic((p1_x, p1_y), (p2_x, p2_y), (p3_x, p3_y), relative: false),
        curve.line((0 * unit, 0 * unit), relative: false),
      )
    )
  ]
]

#let lines = 1pt + gray
/// `municipalityScore`: A municipalityScore object containing `float` values for scores in the range [0.0;100.0]
#let draw(municipalityScore,
          img_height: 300,
          img_width: 300,
          unit: 1em,
          area_scale: true,
          auxiliaryCircles: true
         ) = block[
  #box(height: img_height * unit, width: img_width * unit)[

    #let sectors = municipalityScore.at("sectors", default: ())
    #let num_slices = sectors.len()
    #if num_slices > 0 [
      #place(center + horizon, circle(radius: 125 * unit, stroke: 47 * unit + rgb("#ededed")))
    ]
    #for (i, sector) in sectors.enumerate() [
      #draw_slice(sector.score, i, num_slices, img_height, img_width, unit, area_scale: area_scale)
      #let angle = (i + 0.5) * 2 * calc.pi / num_slices
      #place(
        center + horizon,
        dx: 120 * calc.sin(angle) * unit,
        dy: -120 * calc.cos(angle) * unit,
        block(width: 60 * unit, align(center, text(sector.title, size: 9 * unit))),
      )
    ]

    #for i in range(num_slices) [
      #place(dx: img_width * 0.5 * unit, dy: img_height * 0.5 * unit,
        line(
          stroke: lines,
          start: (0 * unit, 0 * unit),
          end: (
            100 *  calc.sin(i * 2 * calc.pi / num_slices) * unit,
            -100 * calc.cos(i * 2 * calc.pi / num_slices) * unit,
          ),
        )
      )
    ]
    #if auxiliaryCircles [
      #place(center+horizon, circle(stroke: lines, radius: 100 * unit))
      #place(center+horizon, circle(stroke: lines, radius: 80 * unit))
      #place(center+horizon, circle(stroke: lines, radius: 60 * unit))
      #place(center+horizon, circle(stroke: lines, radius: 40 * unit))
      #place(center+horizon, circle(stroke: lines, radius: 20 * unit))
    ]
  ]
]

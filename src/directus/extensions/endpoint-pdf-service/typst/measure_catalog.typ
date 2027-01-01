#import "visualization/utils.typ": slk_light_green

#let catalog = json(sys.inputs.catalog)
#let short-version = if catalog.version.len() <= 45 { catalog.version } else { "" }
#let ink = rgb("#18222f")
#let green = rgb("#316c38")
#let muted = rgb("#505b64")
#let tint = rgb("#f2f5f6")
#let brand = image("slk_resources/StadtLandKlima-Logo.svg", width: 76mm, alt: "Stadt.Land.Klima!")
#let online(url, title) = link(url, underline(offset: 2pt, stroke: 0.6pt, text(fill: green, title)))

#set document(title: "Maßnahmenkatalog " + catalog.version, author: "Stadt.Land.Klima!")
#set text(font: "Roboto", size: 11pt, lang: "de", fill: ink, overhang: false)
#set par(leading: 0.62em)
#set page(paper: "a4", margin: (x: 19mm, y: 22mm))

// Cover
#brand
#v(1fr)
#line(length: 100%, stroke: 5pt + slk_light_green)
#v(6mm)
#text(size: 20pt, fill: green, weight: "bold")[Kommunaler Klimaschutz]
#v(3mm)
#text(size: 44pt, weight: "bold")[Maßnahmenkatalog]
#v(3mm)
#text(size: 20pt, fill: muted)[Version #catalog.version]
#v(14mm)
#block(width: 100%, fill: tint, inset: 14pt)[
  #text(size: 15pt, weight: "bold")[#catalog.count #if catalog.count == 1 [Maßnahme] else [Maßnahmen]]
  #v(5pt)
  #for group in catalog.sectors.slice(0, calc.min(7, catalog.sectors.len())) {
    v(3pt)
    line(length: 100%, stroke: rgb("#d5dcdf") + 0.6pt)
    grid(columns: (1fr, auto), text(size: 13pt, group.title), text(fill: green, weight: "bold", str(group.entries.len())))
  }
  #if catalog.sectors.len() > 7 [
    #v(5pt)
    Weitere Handlungsfelder findest du im Inhaltsverzeichnis.
  ]
]
#v(1fr)
#online(catalog.url, "www.stadt-land-klima.de/measures")
#pagebreak()

#set page(
  header: [
    #set text(size: 10pt, fill: muted)
    *Stadt.Land.Klima!* #h(1fr) Maßnahmenkatalog #short-version
    #v(2pt)
    #line(length: 100%, stroke: 1.5pt + slk_light_green)
  ],
  footer: context [
    #set text(size: 10pt, fill: muted)
    #online(catalog.url, "Katalog online öffnen") #h(1fr)
    #counter(page).display("1 / 1", both: true)
  ],
)
#show heading.where(level: 1): set text(size: 24pt)
#show heading.where(level: 2): set text(size: 18pt, fill: green)
#show heading.where(level: 3): set text(size: 14pt)
#show heading.where(level: 3): set block(above: 16pt, below: 7pt)
#show outline.entry.where(level: 2): set text(fill: green, weight: "bold")
#show outline.entry.where(level: 3): set text(size: 10pt)
#outline(title: [Inhaltsverzeichnis], indent: 12pt)
#pagebreak()

= Einführung und Geltungsbereich

Wie kann deine Kommune die Wärmewende voranbringen, Wege für den Radverkehr
sicherer machen oder sich auf Hitze vorbereiten? Dieser Katalog hilft dir,
aus einem Klimaschutzziel eine konkrete Frage an Verwaltung oder Gemeinderat
zu entwickeln.

Du findest hier alle veröffentlichten Maßnahmen der Version *#catalog.version*.
Die Auswahl gilt für den gesamten Katalog, unabhängig von Suchbegriffen und
Filtern auf der Website. Welche Maßnahmen vor Ort sinnvoll sind, hängt unter
anderem von den Zuständigkeiten der Kommune und der vorhandenen Infrastruktur ab.

= Methodik

*Vom Ziel zur Maßnahme* #linebreak()
Die Einträge sind nach Handlungsfeldern geordnet. Die Kennung und der Titel
helfen dir, eine Maßnahme in dieser Version wiederzufinden. Der Link am
Ende des Eintrags führt zur ausführlichen Beschreibung im Web.

*Wirkung und Aufwand einordnen* #linebreak()
Die vier Angaben stammen aus dem Maßnahmenkatalog. Höhere Werte stehen für
eine stärkere Klimawirkung, eine größere soziale Wirkung, mehr politische
Kontroverse oder höhere Kosten. Die Skala reicht bis fünf. Ein Strich steht
für eine fehlende Angabe. Eine Null ist dagegen ein eingetragener Wert.

*Kriterien nutzen* #linebreak()
Die Kriterien beschreiben, woran du die Umsetzung erkennen kannst.
Geht es zum Beispiel um einen kommunalen Plan, unterscheide zwischen
einem Entwurf, einem formellen Beschluss und den bereits umgesetzten
Schritten. Halte für jeden Schritt fest, welche Quelle ihn belegt.

#block(width: 100%, fill: tint, inset: 13pt)[
  *Lesebeispiel* #linebreak()
  Ein hoher Wert bei der Klimawirkung sagt etwas über das Potenzial einer
  Maßnahme aus. Er gibt keine Auskunft darüber, ob eine bestimmte Kommune sie
  umgesetzt hat. Kommunale Ergebnisse sind in dieser Ausgabe nicht enthalten.
]

#let indicator(label, value) = [
  #text(size: 9pt, fill: muted, label) #h(3pt)
  #strong(if value == none { "–" } else { str(value) })
]

#let paragraph(label, value) = if value != "" {
  block(above: 6pt, below: 0pt)[
    #strong(label)
    #if value.contains("\n") { linebreak() } else { h(3pt) }
    #value
  ]
}

#pagebreak()
= Maßnahmenkatalog

#for group in catalog.sectors {
  heading(level: 2, group.title)
  for entry in group.entries {
    // Keep a short entry together, but let detailed criteria run onto subsequent pages.
    let card = [
      #heading(level: 3)[#entry.code #h(4pt) #entry.name]
      #block(width: 100%, fill: tint, inset: 7pt, sticky: true)[
        #grid(
          columns: (1fr, 1fr, 1fr, 1fr),
          indicator("Klimawirkung", entry.climate),
          indicator("Soziale Wirkung", entry.social),
          indicator("Kontroverse", entry.controversy),
          indicator("Kosten", entry.cost),
        )
      ]
      #if entry.overview != "" { par(entry.overview) }
      #paragraph("Nutzen", entry.benefits)
      #paragraph("Kriterien", entry.criteria)
      #v(5pt)
      #text(size: 9pt, online(entry.url, "Maßnahme online öffnen"))
    ]
    layout(size => {
      let height = measure(card, width: size.width).height
      block(breakable: height > size.height / 2, above: 15pt, card)
    })
  }
}

#pagebreak(weak: true)
= Diskussion und Ausblick

Die Einträge zeigen unterschiedliche Wege zum Klimaschutz. Eine einzelne
Kennzahl reicht für die Entscheidung vor Ort selten aus. Eine Maßnahme kann
viel bewirken und zugleich erhebliche Investitionen erfordern. Wer trägt
die Kosten, wer profitiert und wie lassen sich Nachteile ausgleichen?

== Vom Katalog zum Gespräch

+ *Wähle ein Handlungsfeld.* Welche konkrete Veränderung würde im Alltag
  deiner Kommune einen Unterschied machen?
+ *Prüfe die Zuständigkeit.* Wer kann die Veränderung beschließen? Wer plant
  die Umsetzung und welche Mittel sind im Haushalt vorgesehen?
+ *Vergleiche die Alternativen.* Besprich mit den Betroffenen, wie sich die
  Vorschläge auf Emissionen, Kosten und Teilhabe auswirken.
+ *Vereinbare einen nächsten Schritt.* Halte eine offene Frage, eine zuständige
  Stelle und einen Termin fest, an dem ihr den Fortschritt erneut prüft.

== Mit der passenden Version arbeiten

Wenn sich Rahmenbedingungen ändern, können auch Kriterien und Maßnahmen
überarbeitet werden. Gib beim Weitergeben eines Eintrags seine Kennung
und die Katalogversion an. Auf der Website kannst du zwischen verfügbaren
Versionen wechseln und über die Detailseite Rückmeldung zur Maßnahme geben.

#v(8pt)
#online(catalog.url, [Maßnahmenkatalog #catalog.version öffnen])

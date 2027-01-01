import { randomUUID } from "node:crypto";
import { parseFragment, serializeOuter, type DefaultTreeAdapterMap } from "parse5";
import source from "./nrw2027.source.json" with { type: "json" };

export { source };
type Node = DefaultTreeAdapterMap["childNode"];
function text(node: Node): string {
  return "value" in node ? node.value : "childNodes" in node ? node.childNodes.map(text).join("") : "";
}

export function nrwCampaign() {
  const elements = parseFragment(source.contents).childNodes.filter((node) => "tagName" in node);
  const element = (index: number) => elements[index]!;
  const title = (index: number) => text(element(index));
  const html = (...indices: number[]) => indices.map((index) => serializeOuter(element(index))).join("\n");
  const block = (bundle: string, props: Record<string, unknown>, options: Record<string, unknown> = {}) => ({
    uuid: randomUUID(),
    bundle,
    props,
    options,
  });
  type Block = ReturnType<typeof block>;
  const prose = (content: string) => block("text", { content }, { size: "large" });
  const action = (label: string, link = "#anfrage", secondary = false) =>
    block(
      "campaign_action",
      { label },
      {
        link,
        icon: secondary ? "mdi:arrow-down" : "mdi:calendar-check-outline",
        variant: secondary ? "outline" : "filled",
      },
    );
  const chapter = (heading: string, blocks: Block[], layout = "reading", scene = "none", anchor = "") =>
    block("campaign_chapter", { title: heading, blocks, imageId: "" }, { layout, scene, anchor });
  const story = (chapters: Block[], sticky = false) =>
    block("campaign_story", { chapters }, { sticky, region: "05", color: "dark" });
  const stat = (value: string, label: string) =>
    block(
      "stat",
      { value, label, unit: "", description: "" },
      { layout: "minimal", color: "dark", valueSize: "jumbo" },
    );
  const field = (fieldName: string, label: string, fieldType = "text", required = false, width = "half") =>
    block(
      "form_field",
      { label: [block("form_label", { text: label, description: "" })] },
      { fieldName, fieldType, required, width },
    );
  const topics = element(6).childNodes.filter((node) => node.nodeName === "li");
  const scenes = ["check", "strategy", "council", "bike", "network"];
  if (elements.length !== 18 || topics.length !== scenes.length) throw new Error("Review NRW source structure");
  const steps = topics.map((node, index) => {
    const sentence = text(node).trim();
    const end = sentence.indexOf(":") + 1;
    return chapter(sentence.slice(0, end), [prose(`<p>${sentence.slice(end).trim()}</p>`)], "step", scenes[index]);
  });
  const followUp = block(
    "timeline",
    {
      title: "",
      items: [
        ["Workshop vor Ort", "mdi:account-group-outline"],
        ["Individuelle Beratung", "mdi:message-text-outline"],
        ["Eure Kampagne", "mdi:bullhorn-outline"],
        ["Begleitung im Netzwerk", "mdi:handshake-outline"],
      ].map(([label, icon]) => block("timeline_item", { title: label, date: "", blocks: [] }, { color: "dark", icon })),
    },
    { layout: "left", accentColor: "dark" },
  );
  const form = block(
    "form",
    {
      title: "Workshop anfragen",
      description:
        "Nennt uns eure Kommune und eine Ansprechperson. Wenn ihr schon Ideen für das Wochenende habt, teilt sie gerne mit uns.",
      successMessage: "Danke für eure Anfrage! Wir melden uns bei euch, um das Wochenende gemeinsam zu planen.",
      fields: [
        field("name", "Name", "text", true),
        field("email", "E-Mail-Adresse", "email", true),
        field("municipality", "Kommune", "text", true),
        field("initiative", "Initiative oder Organisation"),
        field("dates", "Bevorzugte Termine"),
        field("participants", "Erwartete Teilnehmendenzahl"),
        field("venue", "Möglicher Veranstaltungsort", "text", false, "full"),
        field("priorities", "Themen und lokale Herausforderungen", "textarea", false, "full"),
      ],
    },
    {
      formKey: "nachhaltiges_nrw_2027",
      notificationEmail: "nrw@stadt-land-klima.de",
      sendCopy: false,
      submitLabel: "Anfrage absenden",
      background: "light",
    },
  );
  return [
    story([
      chapter(
        title(0),
        [
          prose(html(1)),
          action("Workshop anfragen"),
          action("Projekt entdecken", "#entdecken", true),
          prose(html(2, 3)),
        ],
        "hero",
        "poster",
      ),
      chapter(
        "Klimaschutz vor deiner Haustür",
        [
          block(
            "campaign_map",
            {
              caption:
                "Wählt eure Kommune für die Anfrage aus. Die Karte zeigt Klimabewertungen von Stadt.Land.Klima!, keine Workshop-Standorte.",
            },
            { region: "05" },
          ),
          block("campaign_chart", { title: "Wie weit sind die Bewertungen?" }, { region: "05", metric: "progress" }),
          block(
            "campaign_chart",
            { title: "Veröffentlichte Ergebnisse in Punkten" },
            { region: "05", metric: "score" },
          ),
          action("Workshop für unsere Kommune anfragen"),
        ],
        "data",
        "none",
        "entdecken",
      ),
      chapter(title(4), [prose(html(5)), story(steps, true)], "wide"),
      chapter(
        "Ein Wochenende. Fünf Themen.",
        [stat("1", "Workshop-Wochenende"), stat("5", "Themen"), stat("0 €", "Teilnahmekosten")],
        "figures",
      ),
      chapter(title(7), [prose(html(8, 9)), followUp, action("Gemeinsam loslegen")], "split", "strategy"),
      chapter(
        "Das Team hinter dem Projekt",
        Array.from({ length: 3 }, () =>
          block(
            "citation",
            { quote: "", attribution: "", imageId: "", source: "" },
            { style: "pull", accentColor: "dark" },
          ),
        ),
        "voices",
      ),
      chapter(title(10), [prose(html(11, 12))], "split", "network"),
      chapter(title(13), [prose(html(14, 15)), form], "reading", "none", "anfrage"),
      chapter("", [prose(html(16, 17))], "credit"),
    ]),
  ];
}

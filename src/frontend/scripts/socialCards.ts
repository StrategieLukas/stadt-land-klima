import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { renderAsync } from "@resvg/resvg-js";
import { fixedPreviewPaths, staticImagePath } from "../shared/socialPreview";
import { PUBLIC_NUXT_ROUTES } from "../shared/publicRoutes";
import { staticSearchMessages } from "../shared/staticSearchMessages";
import { seoMessages } from "../shared/seoMessages";
import { locales } from "../shared/i18n";
import { socialSvg } from "../server/utils/socialArtwork";

/** Pre-render the finite landing-page set. Serving these files requires neither CMS nor Redis. */
export async function buildSocialCards(root: string, dir: string) {
  const read = async (name: string) =>
    "data:image/svg+xml;base64," + (await readFile(join(root, "assets/images", name + ".svg"), "base64"));
  const [logo, flower, wahlcheck] = await Promise.all(
    ["Stadt-Land-Klima-Logo", "Stadt-Land-Klima-Blume", "Klima-Wahlcheck-Logo"].map(read),
  );
  if (!logo || !flower || !wahlcheck) throw new Error("Missing social artwork");
  const fontFiles = ["RobotoCondensed-Regular", "RobotoCondensed-Bold", "Inter-Regular"].map((name) =>
    join(root, "server/assets/fonts", name + ".ttf"),
  );
  const art = {
    logo,
    flower,
    wahlcheck,
    font: { font: { loadSystemFonts: false, fontFiles, defaultFontFamily: "Roboto Condensed" } },
  };
  for (const locale of locales) {
    await mkdir(join(dir, locale), { recursive: true });
    const copy = staticSearchMessages[locale];
    for (const path of fixedPreviewPaths) {
      const key = PUBLIC_NUXT_ROUTES.find((item) => item.url === path)?.titleKey;
      const title =
        path === "/municipalities"
          ? seoMessages[locale]["municipalities.view.ranking"]
          : path === "/ki"
            ? seoMessages[locale]["seo.preview.profile"]
            : path === "/spenden"
              ? copy["donate.page.title"]
              : key
                ? copy[key]
                : copy["seo.title"];
      const svg = socialSvg(
        { section: path.slice(1).split("/")[0] ?? "", title: title.replace(/ - Stadt\.Land\.Klima!$/, "") },
        art,
      );
      const result = await renderAsync(svg, art.font);
      await writeFile(join(dir, staticImagePath(path, locale).slice("/social/".length)), result.asPng());
    }
  }
}

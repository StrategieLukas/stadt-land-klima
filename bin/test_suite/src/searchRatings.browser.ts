import { launchBrowser } from "./lib/browser.js";
import { assertSearchRatingActions } from "./lib/searchRatings.js";

const origin = new URL(process.env.SLK_TEST_FRONTEND_URL ?? "http://localhost:8080").origin;
const browser = await launchBrowser(true);
try {
  await assertSearchRatingActions(browser, origin);
  console.log("PASS search rating actions, localised contact and registration in German, English and Italian");
} finally {
  await browser.close();
}

export default defineEventHandler((event) => {
  const url = new URL(event.path, "http://localhost");
  const previewToken = url.searchParams.get("preview");
  if (
    previewToken ||
    (/^\/(?:elections|embed)\/wahlcheck(?:\/|$)/.test(url.pathname) && url.searchParams.has("share"))
  ) {
    setResponseHeader(event, "Referrer-Policy", "no-referrer");
    setResponseHeader(event, "Cache-Control", "private, no-store");
  }
});

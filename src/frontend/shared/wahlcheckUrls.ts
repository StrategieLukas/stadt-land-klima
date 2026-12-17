/** Result links open the full public page, including when generated inside an embed. */
export function wahlcheckStandaloneUrl(href: string): string {
  const url = new URL(href);
  url.pathname = url.pathname.replace(/^\/embed\/wahlcheck(?=\/|$)/, "/elections/wahlcheck");
  url.searchParams.delete("share");
  url.hash = "";
  return url.href;
}

export function wahlcheckResultUrl(href: string, result: object): string {
  const url = new URL(wahlcheckStandaloneUrl(href));
  url.hash = new URLSearchParams({ share: btoa(encodeURIComponent(JSON.stringify(result))) }).toString();
  return url.href;
}

export function isStadtlandzahlAvailabilityStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

/** Record only the allowlisted route family. Never include a path parameter or query. */
export function stadtlandzahlRouteFamily(path: string): string {
  const product =
    /^\/api\/collections\/(town-greenness|traffic-calmed-downtown|cycleway-infrastructure)\/(summary|timeseries)\/?(?:\?|$)/.exec(
      path,
    );
  if (product) return `${product[1]}.${product[2]}`;
  // Keep the operation when no reviewed product name is available.
  const operation =
    /^\/api\/collections\/[^/?]+\/(summary|timeseries|items|histogram|render|overview|overview\/(?:regions|municipalities))\/?(?:\?|$)/.exec(
      path,
    );
  if (operation?.[1]) return `collections.${operation[1].replace("/", ".")}`;
  if (/^\/api\/collections\/[^/?]+\/overview\/tiles\/\d+\/\d+\/\d+\.pbf(?:\?|$)/.test(path))
    return "collections.overview.tile";
  if (/^\/api\/collections\/[^/?]+\/maps\/[^/?]+\/tiles\/\d+\/\d+\/\d+\.pbf(?:\?|$)/.test(path))
    return "collections.detail.tile";
  const match = /^\/api\/(areas|histograms|collections|manifests|renders?|search|health)(?=\/|\?|$)/.exec(path);
  return match?.[1] ?? "other";
}

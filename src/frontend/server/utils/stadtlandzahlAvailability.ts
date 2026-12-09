export function isStadtlandzahlAvailabilityStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

/** Record only the allowlisted route family. Never include a path parameter or query. */
export function stadtlandzahlRouteFamily(path: string): string {
  const match = /^\/api\/(areas|histograms|collections|manifests|renders?|search|health)(?=\/|\?|$)/.exec(path);
  return match?.[1] ?? "other";
}

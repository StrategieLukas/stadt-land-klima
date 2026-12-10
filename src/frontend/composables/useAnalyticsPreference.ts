export function useAnalyticsPreference() {
  return useCookie<"1" | null>("slk_analytics", {
    default: () => null,
    path: "/",
    secure: true,
    sameSite: "lax",
    maxAge: 180 * 24 * 60 * 60,
    encode: (value) => value ?? "",
    decode: (value) => (value === "1" ? "1" : null),
  });
}

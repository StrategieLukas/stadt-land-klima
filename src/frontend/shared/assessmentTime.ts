/** Use one civil time for published assessments, including server rendering and PDF exports. */
export function assessmentTime(instant: string, locale: string) {
  const value = new Date(instant);
  if (!Number.isFinite(value.getTime())) return null;
  const timeZone = "Europe/Berlin";
  return {
    date: value.toLocaleDateString(locale, { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }),
    time: value.toLocaleTimeString(locale, { timeZone, hour: "2-digit", minute: "2-digit" }),
  };
}

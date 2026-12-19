export function polarScore(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(100, Math.max(0, Math.round(value * 10) / 10))
    : 0;
}
export function polarRadius(value: number) {
  return Math.sqrt(value / 100);
}
export function polarColor(value: number) {
  return value < 20 ? "#D9000D" : value < 40 ? "#F27C00" : value < 60 ? "#FFD400" : value < 80 ? "#AFCA0B" : "#1DA64A";
}

export function clock(seconds: number, tenths = false) {
  const s = Math.max(0, seconds)
  const whole = tenths ? Math.floor(s * 10) / 10 : Math.floor(s)
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const rest = (whole % 60)
    .toFixed(tenths ? 1 : 0)
    .padStart(tenths ? 4 : 2, "0")
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + rest
}
export function ago(time: number, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - time) / 60000))
  if (minutes < 1) return "now"
  if (minutes < 60) return minutes + "m"
  if (minutes < 1440) return Math.round(minutes / 60) + "h"
  return Math.round(minutes / 1440) + "d"
}

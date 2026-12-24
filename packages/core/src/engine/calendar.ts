export const DAY_S = 86_400;
const DAY_MS = 86_400_000;

function civilFromDays(days: number): { y: number; m: number; d: number } {
  const z = days + 719_468;
  const era = Math.floor(z / 146_097);
  const doe = z - era * 146_097;
  const yoe = Math.floor((doe - Math.floor(doe / 1_460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { y: yoe + era * 400 + (m <= 2 ? 1 : 0), m, d };
}

export function utcYear(unixS: number): number {
  return civilFromDays(Math.floor(unixS / DAY_S)).y;
}

export function formatDayIndex(index: number): string {
  const { y, m, d } = civilFromDays(index);
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function localDayIndex(unixS: number, tzOffsetS: number): number {
  return Math.floor((unixS + tzOffsetS) / DAY_S);
}

export function localMidnight(index: number, tzOffsetS: number): number {
  return index * DAY_S - tzOffsetS;
}

export function timeOfDay(unixS: number, tzOffsetS: number): number {
  return (((unixS + tzOffsetS) % DAY_S) + DAY_S) % DAY_S;
}

export function minuteOfDay(unixS: number, tzOffsetS: number): number {
  return Math.floor(timeOfDay(Math.floor(unixS + tzOffsetS), 0) / 60);
}

export function dayKey(unixS: number, tzOffsetS: number): string {
  return formatDayIndex(localDayIndex(unixS, tzOffsetS));
}

export function dayNumber(day: string): number {
  if (day.length === 10 && day.charCodeAt(4) === 45 && day.charCodeAt(7) === 45) {
    const y =
      (day.charCodeAt(0) - 48) * 1000 +
      (day.charCodeAt(1) - 48) * 100 +
      (day.charCodeAt(2) - 48) * 10 +
      (day.charCodeAt(3) - 48);
    const m = (day.charCodeAt(5) - 48) * 10 + (day.charCodeAt(6) - 48);
    const d = (day.charCodeAt(8) - 48) * 10 + (day.charCodeAt(9) - 48);
    if (y >= 0 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const yr = m <= 2 ? y - 1 : y;
      const era = Math.floor(yr / 400);
      const yoe = yr - era * 400;
      const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
      const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
      return era * 146_097 + doe - 719_468;
    }
  }
  return Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / DAY_MS;
}

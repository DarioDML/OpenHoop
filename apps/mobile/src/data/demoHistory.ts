const DEFAULT_DAYS = 1;
const MAX_DAYS = 20;

export function demoHistoryDays(configured: string | undefined): number {
  const days = Number(configured);
  return Number.isInteger(days) && days >= 1 && days <= MAX_DAYS ? days : DEFAULT_DAYS;
}

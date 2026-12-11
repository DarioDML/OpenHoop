import { LOOK_BACK } from '@/data/lookBack/types';

function pad(value: number): string {
  return value.toString().padStart(2, '0');
}

export function storyReady(year: number, today: string): boolean {
  const current = Number(today.slice(0, 4));
  if (year !== current) return year < current;
  return today >= `${year}-${pad(LOOK_BACK.ready.month)}-${pad(LOOK_BACK.ready.day)}`;
}

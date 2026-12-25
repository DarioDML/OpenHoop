/**
 * The calculation engine: from readings and earlier days to a day's Sleep, HRV, Readiness and Load, each with the
 * breakdown behind it. Everything it uses is an argument: no store, no Bluetooth, no clock, no time zone lookup. The
 * pipeline in `../pipeline` reads the store for it and writes what comes out.
 */
export { computeDays, datesAround, firstToCompute } from './days';
export type { ComputeDaysInput } from './days';
export { computeDay, daySpan, dayWindow } from './day';
export type { ComputedDay, DayExtras, DayWindow } from './day';
export type { DayBreakdown, HrvDayBreakdown, LoadDayBreakdown, ReadinessDayBreakdown, RestingHrSource, SleepDayBreakdown } from './breakdown';
export { engineContext, newestTime } from './context';
export type { EngineContext, EngineReadings, EngineSettings } from './context';
export { dayStart, doneBefore, nightScan, nightScanEnd, pickMainNight, startingNights } from './nights';
export { BLOCK_S } from './blocks';
export type { Block, BlockRun, Span } from './blocks';
export { dayKey, dayNumber, formatDayIndex, localDayIndex, utcYear } from './calendar';
export { SOURCE_RANK, samplesFromRows, validHr } from './samples';

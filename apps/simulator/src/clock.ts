/**
 * Simulated clock (5-minute simulated ticks, speed-controlled playback).
 *
 * Build plan W5: simulated clock never uses wall-clock time for reading timestamps.
 */
import { addMinutes, normalizeTs } from '@twin/shared';

export const DEFAULT_TICK_MINUTES = 5;
export const DEFAULT_START_TIME = '2026-01-15T00:00:00.000Z';
export const DEFAULT_TICKS_PER_SECOND = 1;

export interface SimClockState {
  startTime: string;
  simTime: string;
  tickMinutes: number;
  tickIndex: number;
  ticksPerSecond: number;
}

export class SimClock {
  private readonly startTime: string;
  private simTime: string;
  private readonly tickMinutes: number;
  private tickIndex: number;
  private ticksPerSecond: number;

  constructor(
    options: {
      startTime?: string;
      tickMinutes?: number;
      ticksPerSecond?: number;
    } = {},
  ) {
    this.startTime = normalizeTs(options.startTime ?? DEFAULT_START_TIME);
    this.tickMinutes = options.tickMinutes ?? DEFAULT_TICK_MINUTES;
    this.ticksPerSecond = options.ticksPerSecond ?? DEFAULT_TICKS_PER_SECOND;
    if (!(this.tickMinutes > 0) || !Number.isFinite(this.tickMinutes)) {
      throw new RangeError(`tickMinutes must be a finite number > 0, got ${this.tickMinutes}`);
    }
    if (!(this.ticksPerSecond > 0) || !Number.isFinite(this.ticksPerSecond)) {
      throw new RangeError(
        `ticksPerSecond must be a finite number > 0, got ${this.ticksPerSecond}`,
      );
    }
    this.simTime = this.startTime;
    this.tickIndex = 0;
  }

  /**
   * Returns the timestamp for the next reading and advances the clock by one tick.
   * Tick 0 occurs at `startTime`; tick `n` occurs at `startTime + n * tickMinutes`.
   */
  advance(): { ts: string; tickIndex: number; dtMin: number } {
    const ts = this.simTime;
    const tickIndex = this.tickIndex;
    this.tickIndex += 1;
    this.simTime = addMinutes(this.startTime, this.tickIndex * this.tickMinutes);
    return { ts, tickIndex, dtMin: this.tickMinutes };
  }

  reset(): void {
    this.simTime = this.startTime;
    this.tickIndex = 0;
  }

  setSpeed(ticksPerSecond: number): void {
    if (!(ticksPerSecond > 0) || !Number.isFinite(ticksPerSecond)) {
      throw new RangeError(`ticksPerSecond must be a finite number > 0, got ${ticksPerSecond}`);
    }
    this.ticksPerSecond = ticksPerSecond;
  }

  currentSimTime(): string {
    return this.simTime;
  }

  currentTickIndex(): number {
    return this.tickIndex;
  }

  getTickMinutes(): number {
    return this.tickMinutes;
  }

  getTicksPerSecond(): number {
    return this.ticksPerSecond;
  }

  snapshot(): SimClockState {
    return {
      startTime: this.startTime,
      simTime: this.simTime,
      tickMinutes: this.tickMinutes,
      tickIndex: this.tickIndex,
      ticksPerSecond: this.ticksPerSecond,
    };
  }
}

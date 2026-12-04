/** Thrown by pure engineering functions when an input is physically meaningless. */
export class EngineeringInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EngineeringInputError';
  }
}

export function requireFinite(value: number, name: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new EngineeringInputError(`${name} must be a finite number`);
}

export function requirePositive(value: number, name: string): void {
  requireFinite(value, name);
  if (value <= 0) throw new EngineeringInputError(`${name} must be greater than zero`);
}

export function requireNonNegative(value: number, name: string): void {
  requireFinite(value, name);
  if (value < 0) throw new EngineeringInputError(`${name} must not be negative`);
}

export const clamp = (value: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, value));

/** Move `current` toward `target` by at most `maxDelta` (never overshoots). */
export function approach(current: number, target: number, maxDelta: number): number {
  if (current < target) return Math.min(target, current + maxDelta);
  return Math.max(target, current - maxDelta);
}

/** Replace NaN/Infinity with a fallback so one bad value can never poison the state. */
export const finiteOr = (value: number, fallback: number): number => (Number.isFinite(value) ? value : fallback);

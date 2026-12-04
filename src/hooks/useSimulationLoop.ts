import { useEffect } from 'react';
import { advance, flush } from '../state/store';

/**
 * Single animation-frame loop for the whole app. It converts wall-clock time into a number
 * of fixed simulation steps; it is started once and cleaned up on unmount, so loops never pile up.
 */
export function useSimulationLoop(): void {
  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const tick = (now: number): void => {
      advance(now - last);
      flush();
      last = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    // Background tabs throttle rAF heavily; a slow interval keeps simulated time moving there.
    const interval = window.setInterval(() => {
      if (document.hidden) {
        const now = performance.now();
        advance(now - last);
        flush();
        last = now;
      }
    }, 250);
    return () => {
      cancelAnimationFrame(frame);
      window.clearInterval(interval);
    };
  }, []);
}

import { useEffect } from 'react';

export function useIncomingSection() {
  useEffect(() => {
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (navigation?.type !== 'navigate' || location.hash.length < 2) return;
    const fragment = location.hash.slice(1);
    const main = window.document.getElementById(fragment)?.closest('main');
    if (!main) return;
    // Fonts and embedded editors can change the layout after the
    // first fragment lookup. Keep the incoming link aligned until the user acts.
    const interaction = new AbortController();
    let frame = 0;
    const align = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!interaction.signal.aborted && location.hash.slice(1) === fragment)
          window.document.getElementById(fragment)?.scrollIntoView({ block: 'start' });
      });
    };
    const size = new ResizeObserver(align);
    const stop = () => { interaction.abort(); size.disconnect(); cancelAnimationFrame(frame); };
    for (const event of ['pointerdown', 'wheel', 'touchstart', 'keydown', 'hashchange'])
      window.addEventListener(event, stop, { signal: interaction.signal, passive: true });
    size.observe(main);
    align();
    return stop;
  }, []);
}

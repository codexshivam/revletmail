"use client";

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';

type VitalRecord = {
  route: string;
  lcpMs?: number;
  cls?: number;
  inpMs?: number;
  warmNavMs?: number;
  updatedAt: number;
};

declare global {
  interface Window {
    __revletMailPerf?: {
      currentRoute: string;
      metricsByRoute: Record<string, VitalRecord>;
    };
  }
}

function classifyMailRoute(pathname: string | null): string {
  if (!pathname || pathname === '/') return 'mail:root';
  if (pathname.startsWith('/login')) return 'mail:login';
  if (pathname.startsWith('/mail/thread/')) return 'mail:thread';
  if (pathname.startsWith('/mail/compose/')) return 'mail:compose';
  if (pathname.startsWith('/mail/')) return 'mail:folder';
  return 'mail:other';
}

export function RouteVitalsMonitor() {
  const pathname = usePathname();
  const routeCategory = classifyMailRoute(pathname);
  const routeRef = useRef(routeCategory);
  const navStartRef = useRef<number | null>(null);

  useEffect(() => {
    routeRef.current = routeCategory;
    if (typeof window === 'undefined') return;

    if (!window.__revletMailPerf) {
      window.__revletMailPerf = { currentRoute: routeCategory, metricsByRoute: {} };
    }
    window.__revletMailPerf.currentRoute = routeCategory;
    if (!window.__revletMailPerf.metricsByRoute[routeCategory]) {
      window.__revletMailPerf.metricsByRoute[routeCategory] = {
        route: routeCategory,
        updatedAt: Date.now(),
      };
    }

    if (navStartRef.current !== null) {
      const elapsed = Math.round(performance.now() - navStartRef.current);
      window.__revletMailPerf.metricsByRoute[routeCategory].warmNavMs = elapsed;
      window.__revletMailPerf.metricsByRoute[routeCategory].updatedAt = Date.now();
      window.dispatchEvent(
        new CustomEvent('revlet:web-vital', {
          detail: { metric: 'WARM_NAV', value: elapsed, route: routeCategory },
        })
      );
    }
    navStartRef.current = performance.now();
  }, [routeCategory]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof PerformanceObserver === 'undefined') return;

    const recordMetric = (field: 'lcpMs' | 'cls' | 'inpMs', value: number, metricName: string) => {
      const r = routeRef.current;
      if (!window.__revletMailPerf) {
        window.__revletMailPerf = { currentRoute: r, metricsByRoute: {} };
      }
      const existing = window.__revletMailPerf.metricsByRoute[r] || { route: r, updatedAt: Date.now() };
      existing[field] = value;
      existing.updatedAt = Date.now();
      window.__revletMailPerf.metricsByRoute[r] = existing;
      window.dispatchEvent(
        new CustomEvent('revlet:web-vital', {
          detail: { metric: metricName, value, route: r },
        })
      );
    };

    const observers: PerformanceObserver[] = [];
    let clsTotal = 0;

    try {
      const lcpObs = new PerformanceObserver((list) => {
        const entries = list.getEntries();
        const last = entries[entries.length - 1];
        if (last) {
          recordMetric('lcpMs', Math.round(last.startTime), 'LCP');
        }
      });
      lcpObs.observe({ type: 'largest-contentful-paint', buffered: true });
      observers.push(lcpObs);
    } catch {}

    try {
      const clsObs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as Array<PerformanceEntry & { hadRecentInput?: boolean; value?: number }>) {
          if (!entry.hadRecentInput && typeof entry.value === 'number') {
            clsTotal += entry.value;
            recordMetric('cls', Number(clsTotal.toFixed(4)), 'CLS');
          }
        }
      });
      clsObs.observe({ type: 'layout-shift', buffered: true });
      observers.push(clsObs);
    } catch {}

    try {
      const inpObs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.duration > 0) {
            recordMetric('inpMs', Math.round(entry.duration), 'INP');
          }
        }
      });
      inpObs.observe({ type: 'event', buffered: true } as PerformanceObserverInit);
      observers.push(inpObs);
    } catch {}

    return () => {
      observers.forEach((o) => o.disconnect());
    };
  }, []);

  return null;
}

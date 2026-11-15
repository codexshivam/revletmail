'use client';

import React, { Suspense, useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import {
  Analytics,
  getAnalytics,
  isSupported as isAnalyticsSupported,
  logEvent,
  setUserId,
  setUserProperties,
} from 'firebase/analytics';
import {
  FirebasePerformance,
  getPerformance,
  trace as createPerfTrace,
} from 'firebase/performance';

export const mailFirebaseConfig = {
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'revlet',
  appId:
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID ||
    '1:759307383400:web:7b516df74dd9e91d8f81dd',
  storageBucket:
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
    'revlet.firebasestorage.app',
  apiKey:
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY ||
    'AIzaSyBhVMeSFbsEyJaoxd1Ou7ituOZzt_GaKjA',
  authDomain:
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'revlet.firebaseapp.com',
  messagingSenderId:
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '759307383400',
  measurementId:
    process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID || 'G-NP2115EJB3',
};

let mailApp: FirebaseApp | null = null;
let mailAnalytics: Analytics | null = null;
let mailPerformance: FirebasePerformance | null = null;
let crashListenersAttached = false;

export interface MailCrashReportMeta {
  fatal?: boolean;
  component?: string;
  digest?: string;
  userEmail?: string;
  orgId?: string;
  extra?: Record<string, unknown>;
}

export function getOrInitMailFirebaseApp(): FirebaseApp | null {
  if (typeof window === 'undefined') return null;
  if (!mailApp) {
    mailApp = getApps().length ? getApp() : initializeApp(mailFirebaseConfig);
  }
  return mailApp;
}

export async function initMailFirebaseTelemetry(): Promise<{
  app: FirebaseApp | null;
  analytics: Analytics | null;
  performance: FirebasePerformance | null;
}> {
  if (typeof window === 'undefined') {
    return { app: null, analytics: null, performance: null };
  }

  const app = getOrInitMailFirebaseApp();
  if (!app) {
    return { app: null, analytics: null, performance: null };
  }

  if (!mailPerformance) {
    try {
      mailPerformance = getPerformance(app);
    } catch {
      // Ignore in unsupported environments
    }
  }

  if (!mailAnalytics) {
    try {
      const supported = await isAnalyticsSupported();
      if (supported) {
        mailAnalytics = getAnalytics(app);
      }
    } catch {
      // Ignore if blocked by browser privacy extensions
    }
  }

  if (!crashListenersAttached) {
    crashListenersAttached = true;

    window.addEventListener('error', (event) => {
      const err =
        event.error instanceof Error
          ? event.error
          : new Error(event.message || 'Unhandled window error');
      reportMailCrashException(err, {
        fatal: false,
        component: 'window.onerror',
        extra: {
          filename: event.filename,
          lineno: event.lineno,
          colno: event.colno,
        },
      });
    });

    window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason;
      const err =
        reason instanceof Error
          ? reason
          : new Error(
              typeof reason === 'string'
                ? reason
                : JSON.stringify(reason || 'Unhandled promise rejection')
            );
      reportMailCrashException(err, {
        fatal: false,
        component: 'window.onunhandledrejection',
      });
    });
  }

  return {
    app,
    analytics: mailAnalytics,
    performance: mailPerformance,
  };
}

export function trackMailAnalyticsEvent(
  eventName: string,
  eventParams?: Record<string, unknown>
): void {
  if (typeof window === 'undefined' || !mailAnalytics) return;
  try {
    logEvent(mailAnalytics, eventName, eventParams);
  } catch {
    // Non-fatal
  }
}

export function setMailTelemetryUser(
  userEmail: string | null,
  orgId?: string | null
): void {
  if (typeof window === 'undefined' || !mailAnalytics) return;
  try {
    setUserId(mailAnalytics, userEmail ? userEmail.toLowerCase() : null);
    if (orgId) {
      setUserProperties(mailAnalytics, { org_id: orgId });
    }
  } catch {
    // Non-fatal
  }
}

export function reportMailCrashException(
  error: unknown,
  meta: MailCrashReportMeta = {}
): void {
  if (typeof window === 'undefined') return;

  const errObj =
    error instanceof Error
      ? error
      : new Error(
          typeof error === 'string' ? error : 'Unknown RevletMail error'
        );

  const description =
    `${errObj.name || 'Error'}: ${errObj.message || 'Unknown'}`.slice(0, 150);
  const fatal = Boolean(meta.fatal);

  if (mailAnalytics) {
    try {
      logEvent(mailAnalytics, 'exception', {
        description,
        fatal,
        component: meta.component || 'webmail',
      });
    } catch {
      // Non-fatal
    }
  }

  const payload = {
    app: 'mail.revlet.me',
    appId: mailFirebaseConfig.appId,
    projectId: mailFirebaseConfig.projectId,
    name: errObj.name || 'Error',
    message: (errObj.message || 'Unknown error').slice(0, 2000),
    stack: (errObj.stack || '').slice(0, 8000),
    digest:
      meta.digest || (errObj as Error & { digest?: string }).digest || null,
    fatal,
    component: meta.component || 'webmail',
    url: window.location.href,
    pathname: window.location.pathname,
    userAgent: navigator.userAgent,
    userEmail: meta.userEmail || null,
    orgId: meta.orgId || null,
    extra: meta.extra || null,
    timestamp: new Date().toISOString(),
  };

  try {
    const body = JSON.stringify(payload);
    if (typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'application/json' });
      navigator.sendBeacon('/api/telemetry/crash', blob);
    } else {
      void fetch('/api/telemetry/crash', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    // Never throw from crash reporter
  }
}

export async function measureMailPerformanceTrace<T>(
  traceName: string,
  operation: () => Promise<T>,
  attributes?: Record<string, string>
): Promise<T> {
  if (typeof window === 'undefined' || !mailPerformance) {
    return operation();
  }

  let perfTrace: ReturnType<typeof createPerfTrace> | null = null;
  try {
    perfTrace = createPerfTrace(mailPerformance, traceName);
    if (attributes) {
      for (const [k, v] of Object.entries(attributes)) {
        perfTrace.putAttribute(k, String(v).slice(0, 100));
      }
    }
    perfTrace.start();
  } catch {
    perfTrace = null;
  }

  try {
    const result = await operation();
    perfTrace?.putAttribute('status', 'ok');
    return result;
  } catch (err) {
    perfTrace?.putAttribute('status', 'error');
    throw err;
  } finally {
    try {
      perfTrace?.stop();
    } catch {
      // Ignore
    }
  }
}

function MailRouteTelemetryTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    void initMailFirebaseTelemetry();
  }, []);

  useEffect(() => {
    if (!pathname) return;
    let cancelled = false;

    void initMailFirebaseTelemetry().then(({ analytics }) => {
      if (cancelled || !analytics) return;
      try {
        const search = searchParams?.toString();
        const pagePath = search ? `${pathname}?${search}` : pathname;
        logEvent(analytics, 'page_view', {
          page_path: pagePath,
          page_location: window.location.href,
          page_title: document.title,
        });
      } catch {
        // Non-fatal
      }
    });

    return () => {
      cancelled = true;
    };
  }, [pathname, searchParams]);

  return null;
}

export function RevletMailTelemetryProvider() {
  return (
    <Suspense fallback={null}>
      <MailRouteTelemetryTracker />
    </Suspense>
  );
}

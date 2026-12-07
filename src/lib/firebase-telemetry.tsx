'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import {
  Analytics,
  initializeAnalytics,
  isSupported as isAnalyticsSupported,
  logEvent,
  setAnalyticsCollectionEnabled,
} from 'firebase/analytics';
import {
  Crashlytics,
  getCrashlytics,
  recordError,
} from 'firebase/crashlytics';
import {
  FirebasePerformance,
  initializePerformance,
} from 'firebase/performance';

export const mailFirebaseConfig = {
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'revlet',
  appId:
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID ||
    '1:759307383400:web:7b516df74dd9e91d8f81dd',
  storageBucket:
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
    'revlet.firebasestorage.app',
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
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
let mailCrashlytics: Crashlytics | null = null;

const TELEMETRY_CONSENT_KEY = 'revlet_cookie_preferences_v1';
const SAFE_ROUTES = new Set(['/', '/login', '/mail']);

function hasTelemetryConsent() {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(TELEMETRY_CONSENT_KEY);
    if (!raw) return true;
    return JSON.parse(raw)?.telemetry !== false;
  } catch {
    return true;
  }
}

function telemetryRoute(pathname: string) {
  if (SAFE_ROUTES.has(pathname)) return pathname;
  if (pathname.startsWith('/mail/thread/')) return '/mail/thread';
  if (pathname.startsWith('/mail/compose/')) return '/mail/compose';
  return pathname.startsWith('/mail/') ? '/mail/folder' : '/other';
}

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
  if (!mailFirebaseConfig.apiKey) return null;
  if (!mailApp) {
    mailApp = getApps().length ? getApp() : initializeApp(mailFirebaseConfig);
  }
  return mailApp;
}

function getOrInitMailCrashlytics(app?: FirebaseApp | null): Crashlytics | null {
  if (typeof window === 'undefined') return null;
  if (mailCrashlytics) return mailCrashlytics;
  const targetApp = app || getOrInitMailFirebaseApp();
  if (!targetApp) return null;
  try {
    mailCrashlytics = getCrashlytics(targetApp, {
      appVersion: '1.0.0',
      captureUnhandledErrors: false,
      customAttributes: { app: 'mail.revlet.me' },
    });
  } catch {
    // Ignore in unsupported environments
  }
  return mailCrashlytics;
}

export async function initMailFirebaseTelemetry(): Promise<{
  app: FirebaseApp | null;
  analytics: Analytics | null;
  performance: FirebasePerformance | null;
  crashlytics: Crashlytics | null;
}> {
  if (typeof window === 'undefined') {
    return { app: null, analytics: null, performance: null, crashlytics: null };
  }

  const app = getOrInitMailFirebaseApp();
  if (!app) {
    return { app: null, analytics: null, performance: null, crashlytics: null };
  }

  const consented = hasTelemetryConsent();
  if (mailAnalytics) setAnalyticsCollectionEnabled(mailAnalytics, consented);
  if (mailPerformance) mailPerformance.dataCollectionEnabled = consented;
  if (!consented) return { app, crashlytics: null, analytics: null, performance: null };
  const crashlytics = getOrInitMailCrashlytics(app);

  if (!mailPerformance) {
    try {
      mailPerformance = initializePerformance(app, { instrumentationEnabled: false });
    } catch {
      // Ignore in unsupported environments
    }
  }

  if (!mailAnalytics) {
    try {
      const supported = await isAnalyticsSupported();
      if (supported && hasTelemetryConsent() && !mailAnalytics) {
        mailAnalytics = initializeAnalytics(app, { config: { send_page_view: false } });
      }
    } catch {
      // Ignore if blocked by browser privacy extensions
    }
  }

  return {
    app,
    analytics: mailAnalytics,
    performance: mailPerformance,
    crashlytics,
  };
}

export function reportMailCrashException(
  error: unknown,
  meta: MailCrashReportMeta = {}
): void {
  if (typeof window === 'undefined' || !hasTelemetryConsent()) return;

  const description = error instanceof TypeError ? 'TypeError'
    : error instanceof RangeError ? 'RangeError'
    : error instanceof SyntaxError ? 'SyntaxError' : 'Error';
  const report = new Error(description);
  report.stack = undefined;
  const fatal = Boolean(meta.fatal);
  const component = meta.component === 'MailGlobalError' || meta.component === 'MailErrorBoundary'
    ? meta.component : 'webmail';

  const crashlytics = getOrInitMailCrashlytics();
  if (crashlytics) {
    try {
      const attrs: Record<string, string | number | boolean> = {
        app: 'mail.revlet.me',
        fatal,
        component,
        pathname: telemetryRoute(window.location.pathname),
      };
      recordError(crashlytics, report, attrs);
    } catch {
      // Non-fatal
    }
  }

  if (mailAnalytics && hasTelemetryConsent()) {
    try {
      logEvent(mailAnalytics, 'exception', {
        description,
        fatal,
        component,
        page_location: `https://mail.revlet.me${telemetryRoute(window.location.pathname)}`,
        page_referrer: '',
        page_title: 'RevletMail',
      });
    } catch {
      // Non-fatal
    }
  }
}

function MailRouteTelemetryTracker() {
  const pathname = usePathname();
  useEffect(() => {
    if (!pathname) return;
    let cancelled = false;

    const reportPageView = async () => {
      try {
        const { analytics } = await initMailFirebaseTelemetry();
        if (cancelled || !analytics || !hasTelemetryConsent()) return;
        const pagePath = telemetryRoute(pathname);
        logEvent(analytics, 'page_view', {
          page_path: pagePath,
          page_location: `https://mail.revlet.me${pagePath}`,
          page_referrer: '',
          page_title: 'RevletMail',
        });
      } catch {
        // Non-fatal
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === TELEMETRY_CONSENT_KEY || event.key === null) void reportPageView();
    };
    void reportPageView();
    window.addEventListener('storage', onStorage);
    window.addEventListener('revlet-telemetry-consent-changed', reportPageView);

    return () => {
      cancelled = true;
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('revlet-telemetry-consent-changed', reportPageView);
    };
  }, [pathname]);

  return null;
}

export function RevletMailTelemetryProvider() {
  return <MailRouteTelemetryTracker />;
}

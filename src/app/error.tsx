'use client';

import { useEffect } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { reportMailCrashException } from '@/lib/firebase-telemetry';

export default function MailErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('RevletMail Application Error:', error);
    reportMailCrashException(error, {
      fatal: false,
      component: 'MailErrorBoundary',
      digest: error.digest,
    });
  }, [error]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-slate-200/80 rounded-2xl shadow-lg p-8 text-center space-y-5">
        <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200/60 flex items-center justify-center mx-auto text-amber-600">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">
            Something went wrong
          </h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            An unexpected error occurred in RevletMail. Your messages are safe and our telemetry system has logged this issue.
          </p>
        </div>
        <div className="pt-1 flex justify-center">
          <Button
            onClick={() => reset()}
            className="h-9 px-4 text-xs font-semibold bg-slate-900 hover:bg-black text-white rounded-lg gap-2"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reload Inbox
          </Button>
        </div>
      </div>
    </div>
  );
}

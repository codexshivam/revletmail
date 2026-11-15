'use client';

import { useEffect } from 'react';
import { AlertOctagon, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { reportMailCrashException } from '@/lib/firebase-telemetry';

export default function MailGlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('RevletMail Global Error:', error);
    reportMailCrashException(error, {
      fatal: true,
      component: 'MailGlobalError',
      digest: error.digest,
    });
  }, [error]);

  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4 font-sans text-slate-800 antialiased">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-xl p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center mx-auto text-red-600">
            <AlertOctagon className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold text-slate-900 tracking-tight">
              Critical Webmail Error
            </h1>
            <p className="text-xs text-slate-500 leading-relaxed">
              A critical exception occurred while rendering RevletMail. Please reload the application.
            </p>
          </div>
          <div className="pt-1 flex justify-center">
            <Button
              onClick={() => reset()}
              className="h-9 px-4 text-xs font-semibold bg-slate-900 hover:bg-black text-white rounded-lg gap-2"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reload Application
            </Button>
          </div>
        </div>
      </body>
    </html>
  );
}

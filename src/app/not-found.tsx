import type { Metadata } from 'next';
import Link from 'next/link';
import { Mail, LifeBuoy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AuthFrame } from '@/components/layout/auth-frame';

export const metadata: Metadata = {
  title: 'Page Not Found',
  description: 'The requested page does not exist or has been relocated.',
  robots: {
    index: false,
    follow: false,
  },
};

export default function NotFound() {
  return (
    <AuthFrame>
      <div className="w-full max-w-[460px] bg-white border border-slate-200/80 shadow-[0_8px_30px_rgb(0,0,0,0.02)] rounded-2xl p-6 sm:p-10 space-y-6 text-center animate-in fade-in duration-300">
        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-headline font-bold text-slate-900 tracking-tight">
            Page Not Found
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 font-normal leading-relaxed">
            The requested page or mailbox resource does not exist or has been relocated within Revlet Mail.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <Link href="/login" className="flex-1">
            <Button className="w-full bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs h-10 gap-2 rounded-lg">
              <Mail className="w-4 h-4" />
              Sign In to Webmail
            </Button>
          </Link>
          <a
            href="https://revlet.me/contact/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1"
          >
            <Button
              variant="outline"
              className="w-full border-slate-200 text-slate-700 hover:text-black hover:bg-slate-50 font-semibold text-xs h-10 gap-2 rounded-lg transition-colors group"
            >
              <LifeBuoy className="w-4 h-4 text-slate-400 group-hover:text-black transition-colors" />
              Support
            </Button>
          </a>
        </div>
      </div>
    </AuthFrame>
  );
}

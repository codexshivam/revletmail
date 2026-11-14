"use client";

import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import {
  Smartphone,
  Laptop,
  Check,
  Copy,
  Calendar,
  Contact,
  Server,
  KeyRound,
  ShieldCheck,
  ExternalLink,
} from 'lucide-react';

interface ExternalSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  userEmail?: string;
}

export function ExternalSyncModal({ isOpen, onClose, userEmail }: ExternalSyncModalProps) {
  const displayEmail = userEmail || 'you@yourdomain.com';
  const { toast } = useToast();
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const caldavUrl = typeof window !== 'undefined'
    ? `${window.location.origin}/.well-known/caldav`
    : 'https://mail.revlet.me/.well-known/caldav';

  const carddavUrl = typeof window !== 'undefined'
    ? `${window.location.origin}/.well-known/carddav`
    : 'https://mail.revlet.me/.well-known/carddav';

  const handleCopy = (val: string, label: string) => {
    navigator.clipboard.writeText(val);
    setCopiedField(label);
    toast({
      title: 'Copied to clipboard',
      description: `${label}: ${val}`,
    });
    setTimeout(() => setCopiedField(null), 2000);
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl max-h-[88vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-blue-100 rounded-lg text-blue-700">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold text-zinc-900">
                Sync with Phone &amp; Desktop (CalDAV / CardDAV)
              </DialogTitle>
              <DialogDescription className="text-xs text-zinc-500">
                Sync contacts and calendar natively with Apple iOS, macOS, Android, and Thunderbird.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto space-y-4 py-2 pr-1 text-xs">
          {/* Quick Endpoint Overview Card */}
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-2.5">
            <h4 className="font-semibold text-zinc-800 text-xs flex items-center space-x-1.5">
              <Server className="w-3.5 h-3.5 text-zinc-500" />
              <span>Calendar &amp; Contacts Sync</span>
            </h4>

            {/* CalDAV URL */}
            <div className="flex items-center justify-between p-2 rounded-lg bg-white border border-zinc-200">
              <div className="min-w-0 flex items-center space-x-2">
                <Calendar className="w-4 h-4 text-blue-600 shrink-0" />
                <div className="truncate">
                  <span className="font-medium text-zinc-700 block">CalDAV Calendar URL:</span>
                  <code className="font-mono text-[11px] text-zinc-900 truncate">{caldavUrl}</code>
                </div>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => handleCopy(caldavUrl, 'CalDAV URL')}
                className="h-7 px-2 shrink-0 text-zinc-500 hover:text-zinc-900 ml-2"
              >
                {copiedField === 'CalDAV URL' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </Button>
            </div>

            {/* CardDAV URL */}
            <div className="flex items-center justify-between p-2 rounded-lg bg-white border border-zinc-200">
              <div className="min-w-0 flex items-center space-x-2">
                <Contact className="w-4 h-4 text-purple-600 shrink-0" />
                <div className="truncate">
                  <span className="font-medium text-zinc-700 block">CardDAV Contacts URL:</span>
                  <code className="font-mono text-[11px] text-zinc-900 truncate">{carddavUrl}</code>
                </div>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => handleCopy(carddavUrl, 'CardDAV URL')}
                className="h-7 px-2 shrink-0 text-zinc-500 hover:text-zinc-900 ml-2"
              >
                {copiedField === 'CardDAV URL' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </Button>
            </div>

            {/* Credentials Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
              <div className="p-2 rounded-lg bg-white border border-zinc-200 flex justify-between items-center">
                <span className="text-zinc-500 font-medium">Username:</span>
                <span className="font-mono text-zinc-900 font-semibold">{displayEmail}</span>
              </div>
              <div className="p-2 rounded-lg bg-white border border-zinc-200 flex justify-between items-center">
                <span className="text-zinc-500 font-medium">Port / Security:</span>
                <span className="font-mono text-zinc-900 font-semibold">443 (SSL/TLS)</span>
              </div>
            </div>
          </div>

          {/* Setup Guide per Platform */}
          <div className="space-y-2">
            <h4 className="font-semibold text-zinc-800 uppercase tracking-wider text-[11px]">
              Platform Setup Instructions
            </h4>

            <Tabs defaultValue="apple" className="w-full">
              <TabsList className="w-full grid grid-cols-3 h-8 bg-zinc-100 p-0.5">
                <TabsTrigger value="apple" className="text-xs">
                  Apple iOS / macOS
                </TabsTrigger>
                <TabsTrigger value="android" className="text-xs">
                  Android (DAVx⁵)
                </TabsTrigger>
                <TabsTrigger value="thunderbird" className="text-xs">
                  Thunderbird
                </TabsTrigger>
              </TabsList>

              {/* iOS / macOS */}
              <TabsContent value="apple" className="mt-3 space-y-2 rounded-lg border border-zinc-200 p-3 bg-white">
                <ol className="list-decimal list-inside space-y-1.5 text-zinc-600 leading-relaxed">
                  <li>
                    Open <strong>Settings</strong> &gt; <strong>Apps</strong> &gt; <strong>Calendar</strong> (or <strong>Contacts</strong>).
                  </li>
                  <li>
                    Tap <strong>Calendar Accounts</strong> &gt; <strong>Add Account</strong> &gt; <strong>Other</strong>.
                  </li>
                  <li>
                    Choose <strong>Add CalDAV Account</strong> (for Calendar) or <strong>Add CardDAV Account</strong> (for Contacts).
                  </li>
                  <li>
                    Server:{' '}
                    <code className="font-mono bg-zinc-100 px-1 py-0.5 rounded text-zinc-900">
                      mail.revlet.me
                    </code>
                  </li>
                  <li>
                    Enter your email (<code className="font-mono">{displayEmail}</code>) and your Revlet account password.
                  </li>
                  <li>
                    Tap <strong>Next</strong>. Your events and address books will immediately sync in the native Apple Calendar and Contacts apps!
                  </li>
                </ol>
              </TabsContent>

              {/* Android */}
              <TabsContent value="android" className="mt-3 space-y-2 rounded-lg border border-zinc-200 p-3 bg-white">
                <ol className="list-decimal list-inside space-y-1.5 text-zinc-600 leading-relaxed">
                  <li>
                    Install <strong>DAVx⁵</strong> from Google Play or F-Droid (the standard open-source CalDAV/CardDAV sync adapter for Android).
                  </li>
                  <li>
                    Tap <strong>+ Add Account</strong> and select <strong>Login with URL and user name</strong>.
                  </li>
                  <li>
                    Base URL:{' '}
                    <code className="font-mono bg-zinc-100 px-1 py-0.5 rounded text-zinc-900">
                      https://mail.revlet.me
                    </code>
                  </li>
                  <li>
                    Enter your email (<code className="font-mono">{displayEmail}</code>) and password.
                  </li>
                  <li>
                    DAVx⁵ will auto-detect your RevletMail calendars and address books. Tap <strong>Create Account</strong> to sync with Google Calendar or your default Android apps.
                  </li>
                </ol>
              </TabsContent>

              {/* Thunderbird */}
              <TabsContent value="thunderbird" className="mt-3 space-y-2 rounded-lg border border-zinc-200 p-3 bg-white">
                <ol className="list-decimal list-inside space-y-1.5 text-zinc-600 leading-relaxed">
                  <li>
                    In Thunderbird, open the <strong>Calendar</strong> tab and click <strong>New Calendar</strong>.
                  </li>
                  <li>
                    Select <strong>On the Network</strong> &gt; <strong>CalDAV</strong>.
                  </li>
                  <li>
                    Username: <code className="font-mono">{displayEmail}</code>
                  </li>
                  <li>
                    Location:{' '}
                    <code className="font-mono bg-zinc-100 px-1 py-0.5 rounded text-zinc-900">
                      {caldavUrl}
                    </code>
                  </li>
                  <li>
                    Click <strong>Find Calendars</strong>, enter your password, and select your RevletMail calendars to activate sync.
                  </li>
                </ol>
              </TabsContent>
            </Tabs>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

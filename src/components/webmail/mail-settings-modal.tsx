"use client";

import { DevicePasswords } from './device-passwords';
import { useSecurityRequest } from './use-security-request';
import React, { useState, useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { useRevletMail } from '@/context/revlet-mail-context';
import { MAIL_PAGE_SIZES, normalizeMailPageSize } from '@/lib/mail-pagination';
import { sanitizeEmailHtml } from '@/lib/html-sanitizer';
import {
  User,
  Sliders,
  Shield,
  Plus,
  Trash2,
  X,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  Check,
  Loader2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  FileText,
  Edit3,
  Smartphone,
  KeyRound,
  Mail,
  Download,
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Link2,
  RemoveFormatting,
  Server,
} from 'lucide-react';
import { StepUpMfaModal } from './step-up-mfa-modal';
import { cn } from '@/lib/utils';
import { sanitizeUserError } from '@/lib/sanitize-error';

interface GmailSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenRules?: () => void;
  initialTab?: SettingsTab;
}

type SettingsTab = 'general' | 'accounts' | 'snippets' | 'filters' | 'imap-pop' | 'app-passwords' | 'signin-security' | 'password' | 'data-privacy';
const SETTINGS_TABS = ['general', 'accounts', 'snippets', 'filters', 'imap-pop', 'app-passwords', 'signin-security', 'password', 'data-privacy'];

export function GmailSettingsModal({
  isOpen,
  onClose,
  onOpenRules,
  initialTab,
}: GmailSettingsModalProps) {
  const security = useSecurityRequest();
  const {
    currentUser,
    sortedJmapIdentities,
    updateIdentityProfile,
    userSettings,
    orgImapPopPolicy,
    updateUserSettings,
  } = useRevletMail();
  const { toast } = useToast();

  // Sign-in security state
  const [mfaTotpEnabled, setMfaTotpEnabled] = useState(false);
  const [mfaTotpSecret, setMfaTotpSecret] = useState<string | null>(null);
  const [mfaTotpUri, setMfaTotpUri] = useState<string | null>(null);
  const [mfaTotpQr, setMfaTotpQr] = useState<string | null>(null);
  const [mfaTotpCode, setMfaTotpCode] = useState('');

  useEffect(() => {
    if (!mfaTotpUri) {
      setMfaTotpQr(null);
      return;
    }
    QRCode.toDataURL(mfaTotpUri, { width: 176, margin: 1 })
      .then(setMfaTotpQr)
      .catch(() => setMfaTotpQr(null));
  }, [mfaTotpUri]);
  const [mfaPasskeys, setMfaPasskeys] = useState<Array<{ id: string; label: string; createdAt?: string }>>([]);
  const [mfaPasskeyLabel, setMfaPasskeyLabel] = useState('');
  const [mfaShowAddPasskey, setMfaShowAddPasskey] = useState(false);
  const [mfaLoading, setMfaLoading] = useState(true);
  const [mfaSecondaryEmail, setMfaSecondaryEmail] = useState('');
  const [mfaSecondaryVerified, setMfaSecondaryVerified] = useState(false);
  const [mfaEmailSent, setMfaEmailSent] = useState(false);
  const [mfaEmailCode, setMfaEmailCode] = useState('');
  const [mfaEnforced, setMfaEnforced] = useState(false);
  const [mfaBackupRemaining, setMfaBackupRemaining] = useState(0);
  const [mfaBackupCodes, setMfaBackupCodes] = useState<string[] | null>(null);
  const [mfaTotpDisableMode, setMfaTotpDisableMode] = useState(false);
  const [isStepUpOpen, setIsStepUpOpen] = useState(false);
  const [isExportingSiem, setIsExportingSiem] = useState(false);

  const downloadSiemNdjson = async (stepUpToken?: string) => {
    setIsExportingSiem(true);
    try {
      const headers: Record<string, string> = {};
      if (stepUpToken) headers['x-revlet-stepup'] = stepUpToken;
      const res = await fetch('/api/mail/audit/export?format=ndjson', { headers });
      if (res.status === 403) {
        const d = await res.json().catch(() => ({}));
        if (d.code === 'STEP_UP_REQUIRED' || /verification|step-up|mfa/i.test(d.error || '')) {
          setIsStepUpOpen(true);
          return;
        }
        throw new Error(d.error || 'Permission denied');
      }
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Could not download activity log');
      }
      const text = await res.text();
      const blob = new Blob([text], { type: 'application/x-ndjson' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `revletmail-activity-${new Date().toISOString().slice(0, 10)}.ndjson`;
      a.click();
      URL.revokeObjectURL(url);
      toast({ title: 'Activity log downloaded' });
    } catch {
      toast({ title: 'Could not download activity log', variant: 'destructive' });
    } finally {
      setIsExportingSiem(false);
    }
  };

  const loadMfa = () => {
    setMfaLoading(true);
    fetch('/api/auth/mfa')
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && d.mfa) {
          setMfaEnforced(Boolean(d.enforceMfa));
          setMfaTotpEnabled(Boolean(d.mfa.totpEnabled));
          setMfaPasskeys(Array.isArray(d.mfa.passkeys) ? d.mfa.passkeys : []);
          setMfaSecondaryEmail(d.mfa.secondaryEmail || '');
          setMfaSecondaryVerified(Boolean(d.mfa.secondaryEmailVerified));
          setMfaBackupRemaining(Number(d.mfa.backupCodesRemaining || 0));
        }
      })
      .catch(() => {})
      .finally(() => setMfaLoading(false));
  };

  useEffect(() => {
    if (isOpen) loadMfa();
  }, [isOpen]);

  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [telemetryEnabled, setTelemetryEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return JSON.parse(window.localStorage.getItem('revlet_cookie_preferences_v1') || 'null')?.telemetry === true;
    } catch {
      return false;
    }
  });
  const [mobileView, setMobileView] = useState<'menu' | 'detail'>('menu');
  const panelRef = useRef<HTMLDivElement>(null);

  // Persist active tab in sessionStorage so reloads reopen the last tab
  const settingsTabStorageKey = `revletmail_settings_tab:${currentUser?.userId || currentUser?.email || 'default'}`;

  // General Settings State
  const [pageSize, setPageSize] = useState(() => normalizeMailPageSize(userSettings?.pageSize));
  const [undoSendSeconds, setUndoSendSeconds] = useState(String(userSettings?.undoSendSeconds ?? 5));
  const [defaultReplyBehavior, setDefaultReplyBehavior] = useState<'reply' | 'reply_all'>(
    userSettings?.defaultReplyMode || 'reply'
  );
  const [keyboardShortcuts, setKeyboardShortcuts] = useState(userSettings?.keyboardShortcuts ?? true);
  const [conversationView, setConversationView] = useState(userSettings?.conversationView ?? true);
  const [newestOnTop, setNewestOnTop] = useState(userSettings?.newestOnTop ?? false);
  const [desktopNotifications, setDesktopNotifications] = useState(
    userSettings?.desktopNotifications ?? false
  );

  // IMAP & POP Settings State
  const [popStatus, setPopStatus] = useState<'disabled' | 'all' | 'from_now'>(
    userSettings?.imapPop?.popStatus ?? 'disabled'
  );
  const [popDeleteBehavior, setPopDeleteBehavior] = useState<'keep' | 'mark_read' | 'archive' | 'delete'>(
    userSettings?.imapPop?.popDeleteBehavior ?? 'keep'
  );
  const [imapEnabled, setImapEnabled] = useState<boolean>(
    userSettings?.imapPop?.imapEnabled ?? true
  );
  const [imapAutoExpunge, setImapAutoExpunge] = useState<boolean>(
    userSettings?.imapPop?.imapAutoExpunge ?? true
  );
  const [imapExpungeAction, setImapExpungeAction] = useState<'archive' | 'trash' | 'delete_forever'>(
    userSettings?.imapPop?.imapExpungeAction ?? 'archive'
  );
  const [imapFolderSizeLimit, setImapFolderSizeLimit] = useState<'unlimited' | 1000 | 2000 | 5000 | 10000>(
    userSettings?.imapPop?.imapFolderSizeLimit ?? 'unlimited'
  );

  // Identity & Signature State
  const [selectedIdentityId, setSelectedIdentityId] = useState<string>('');
  const [signatureName, setSignatureName] = useState('');
  const [signatureHtml, setSignatureHtml] = useState('');
  const [identityDrafts, setIdentityDrafts] = useState<
    Record<string, { displayName: string; signatureHtml: string }>
  >({});
  const [isSaving, setIsSaving] = useState(false);

  // Password Update State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  // Blocked Senders State
  const [blockedSenders, setBlockedSenders] = useState<string[]>([]);
  const [newBlockedSender, setNewBlockedSender] = useState('');

  // Saved text State
  interface SnippetItem {
    id: string;
    title: string;
    body: string;
  }
  const [snippets, setSnippets] = useState<SnippetItem[]>([]);
  const [editingSnippetId, setEditingSnippetId] = useState<string | null>(null);
  const [snippetTitle, setSnippetTitle] = useState('');
  const [snippetBody, setSnippetBody] = useState('');
  const snippetEditorRef = useRef<HTMLDivElement>(null);

  const toSnippetHtml = (raw: string) => {
    if (!raw) return '';
    return raw.includes('<') && raw.includes('>')
      ? sanitizeEmailHtml(raw)
      : raw
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/\n/g, '<br />');
  };

  const syncSnippetEditor = () => {
    if (!snippetEditorRef.current) return;
    const rawHtml = snippetEditorRef.current.innerHTML;
    const isEmpty = !snippetEditorRef.current.innerText.trim() && !/<(img|hr|ul|ol|li|a)\b/i.test(rawHtml);
    setSnippetBody(isEmpty ? '' : sanitizeEmailHtml(rawHtml));
  };

  const setSnippetEditorContent = (raw: string) => {
    const html = toSnippetHtml(raw);
    setSnippetBody(html);
    if (snippetEditorRef.current) {
      snippetEditorRef.current.innerHTML = html;
    }
  };

  const execSnippetFormat = (command: string, value?: string) => {
    if (!snippetEditorRef.current) return;
    snippetEditorRef.current.focus();
    document.execCommand(command, false, value);
    syncSnippetEditor();
  };

  const insertSnippetVariable = (token: string) => {
    if (!snippetEditorRef.current) return;
    snippetEditorRef.current.focus();
    document.execCommand('insertText', false, token);
    syncSnippetEditor();
  };

  const handleInsertSnippetLink = () => {
    const url = window.prompt('Enter URL (https://...)');
    if (!url) return;
    const trimmed = url.trim();
    if (!/^https?:\/\//i.test(trimmed) && !/^mailto:/i.test(trimmed)) return;
    execSnippetFormat('createLink', trimmed);
  };

  const persistSnippetsToServer = async (next: SnippetItem[]) => {
    try {
      const response = await fetch('/api/mail/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snippets: next }),
      });
      if (!response.ok) throw new Error('Could not save snippets.');
      return true;
    } catch {
      toast({ title: 'Could not save snippets', variant: 'destructive' });
      return false;
    }
  };

  const snippetStorageKey =
    currentUser?.userId || currentUser?.email
      ? `revlet_user_snippets:${String(currentUser.userId || currentUser.email).trim().toLowerCase()}`
      : null;

  const loadSnippets = async () => {
    try {
      localStorage.removeItem('revlet_user_snippets');
    } catch {}
    if (!snippetStorageKey) {
      setSnippets([]);
      return;
    }
    try {
      const res = await fetch('/api/mail/settings');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.snippets)) {
          setSnippets(data.snippets);
          localStorage.setItem(snippetStorageKey, JSON.stringify(data.snippets));
          return;
        }
      }
    } catch {}
    try {
      const saved = localStorage.getItem(snippetStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setSnippets(parsed);
          return;
        }
      }
    } catch {}
    setSnippets([]);
  };

  const generalDirty = pageSize !== normalizeMailPageSize(userSettings?.pageSize)
    || undoSendSeconds !== String(userSettings?.undoSendSeconds ?? 5)
    || defaultReplyBehavior !== (userSettings?.defaultReplyMode || 'reply')
    || keyboardShortcuts !== (userSettings?.keyboardShortcuts ?? true)
    || conversationView !== (userSettings?.conversationView ?? true)
    || newestOnTop !== (userSettings?.newestOnTop ?? false)
    || desktopNotifications !== (userSettings?.desktopNotifications ?? false);
  const identityDirty = sortedJmapIdentities.some(identity => {
    const draft = identity.id === selectedIdentityId
      ? { displayName: signatureName, signatureHtml } : identityDrafts[identity.id];
    if (!draft) return false;
    const email = identity.email.toLowerCase();
    const savedName = typeof window !== 'undefined' ? localStorage.getItem(`revlet_display_name_${email}`) : null;
    const savedSignature = typeof window !== 'undefined' ? localStorage.getItem(`revlet_signature_${email}`) : null;
    return draft.displayName !== (savedName ?? identity.name ?? '')
      || draft.signatureHtml !== (savedSignature ?? identity.htmlSignature ?? '');
  });
  const savedSnippet = snippets.find(snippet => snippet.id === editingSnippetId);
  const snippetDirty = snippetTitle !== (savedSnippet?.title ?? '') || snippetBody !== (savedSnippet?.body ?? '');
  const filtersDirty = JSON.stringify(blockedSenders) !== JSON.stringify(userSettings?.blockedSenders ?? []);
  const passwordDirty = Boolean(currentPassword || newPassword || confirmPassword);
  const dirtyByTab: Partial<Record<SettingsTab, boolean>> = {
    general: generalDirty, accounts: identityDirty, snippets: snippetDirty, filters: filtersDirty, password: passwordDirty,
  };
  const hasUnsavedChanges = Object.values(dirtyByTab).some(Boolean);

  useEffect(() => {
    if (!isOpen) return;
    let target = initialTab ?? 'general';
    try {
      const saved = sessionStorage.getItem(settingsTabStorageKey);
      if (!initialTab && saved && SETTINGS_TABS.includes(saved)) target = saved as SettingsTab;
    } catch {}
    setActiveTab(target);
    setMobileView(target === 'general' ? 'menu' : 'detail');
  }, [isOpen, initialTab, settingsTabStorageKey]);

  const switchTab = (next: SettingsTab) => {
    if (next !== activeTab && dirtyByTab[activeTab] && !window.confirm('This tab has unsaved edits. Switch tabs and keep editing later?')) return;
    setActiveTab(next);
    setMobileView('detail');
    try { sessionStorage.setItem(settingsTabStorageKey, next); } catch {}
  };

  const requestClose = () => {
    if (hasUnsavedChanges && !window.confirm('Discard unsaved settings changes?')) return;
    setEditingSnippetId(null);
    setSnippetTitle('');
    setSnippetBody('');
    onClose();
  };

  useEffect(() => {
    if (!isOpen || !hasUnsavedChanges) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsavedChanges, isOpen]);

  useEffect(() => {
    if (activeTab === 'snippets' && snippetEditorRef.current) {
      const targetHtml = toSnippetHtml(snippetBody);
      if (snippetEditorRef.current.innerHTML !== targetHtml && document.activeElement !== snippetEditorRef.current) {
        snippetEditorRef.current.innerHTML = targetHtml;
      }
    }
  }, [activeTab, editingSnippetId]);

  useEffect(() => {
    const handleOpenTab = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (isOpen && detail && SETTINGS_TABS.includes(detail)) {
        switchTab(detail as SettingsTab);
      }
    };
    window.addEventListener('revlet_open_settings_tab', handleOpenTab);
    return () => window.removeEventListener('revlet_open_settings_tab', handleOpenTab);
  });

  const handleSaveSnippet = async () => {
    const cleanedBody = sanitizeEmailHtml(snippetBody).trim();
    if (!snippetTitle.trim() || !cleanedBody) {
      toast({
        title: 'Title and content required',
        description: 'Please provide both a title and message template body.',
        variant: 'destructive',
      });
      return;
    }

    let next: SnippetItem[];
    if (editingSnippetId) {
      next = snippets.map((s) =>
        s.id === editingSnippetId
          ? { ...s, title: snippetTitle.trim(), body: cleanedBody }
          : s
      );
    } else {
      const newItem: SnippetItem = {
        id: `snip-${Date.now().toString(36)}`,
        title: snippetTitle.trim(),
        body: cleanedBody,
      };
      next = [newItem, ...snippets];
    }

    if (!await persistSnippetsToServer(next)) return;
    setSnippets(next);
    if (snippetStorageKey) {
      localStorage.setItem(snippetStorageKey, JSON.stringify(next));
    }
    window.dispatchEvent(new Event('revlet_snippets_updated'));

    setEditingSnippetId(null);
    setSnippetTitle('');
    setSnippetEditorContent('');
    toast({
      title: editingSnippetId ? 'Snippet updated' : 'Snippet created',
      description: 'Your template is ready to use in the compose window.',
    });
  };

  const handleDeleteSnippet = async (id: string) => {
    const next = snippets.filter((s) => s.id !== id);
    if (!await persistSnippetsToServer(next)) return;
    setSnippets(next);
    if (snippetStorageKey) {
      localStorage.setItem(snippetStorageKey, JSON.stringify(next));
    }
    window.dispatchEvent(new Event('revlet_snippets_updated'));
    if (editingSnippetId === id) {
      setEditingSnippetId(null);
      setSnippetTitle('');
      setSnippetEditorContent('');
    }
    toast({ title: 'Snippet deleted' });
  };

  // Sync identities selection when modal opens or identities load
  useEffect(() => {
    if (!isOpen) { setIdentityDrafts({}); setSelectedIdentityId(''); return; }
    if (!sortedJmapIdentities.length || sortedJmapIdentities.some(i => i.id === selectedIdentityId)) return;
    const active =
      sortedJmapIdentities.find((i) => i.id === selectedIdentityId) ||
      sortedJmapIdentities[0];
    const savedSig =
      typeof window !== 'undefined'
        ? localStorage.getItem(`revlet_signature_${active.email.toLowerCase()}`) ?? active.htmlSignature ?? ''
        : active.htmlSignature ?? '';
    const savedName =
      typeof window !== 'undefined'
        ? localStorage.getItem(`revlet_display_name_${active.email.toLowerCase()}`) ?? active.name ?? ''
        : active.name ?? '';

    setSelectedIdentityId(active.id);
    setSignatureName(savedName);
    setSignatureHtml(savedSig);
    setIdentityDrafts({});
  }, [isOpen, selectedIdentityId, sortedJmapIdentities]);

  // Load persisted user preferences from userSettings & localStorage when modal opens
  useEffect(() => {
    if (!isOpen) return;
    loadSnippets();
    setPasswordError(null);
    setPasswordSuccess(null);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    if (userSettings) {
      setPageSize(normalizeMailPageSize(userSettings.pageSize));
      setUndoSendSeconds(String(userSettings.undoSendSeconds ?? 5));
      setDefaultReplyBehavior(userSettings.defaultReplyMode || 'reply');
      setKeyboardShortcuts(userSettings.keyboardShortcuts ?? true);
      setConversationView(userSettings.conversationView ?? true);
      setNewestOnTop(userSettings.newestOnTop ?? false);
      setDesktopNotifications(userSettings.desktopNotifications ?? false);
      setBlockedSenders(userSettings.blockedSenders || []);
      const effectiveImapPop =
        orgImapPopPolicy?.allowUserOverride === false && orgImapPopPolicy.enforcedSettings
          ? orgImapPopPolicy.enforcedSettings
          : userSettings.imapPop;
      setPopStatus(effectiveImapPop?.popStatus ?? 'disabled');
      setPopDeleteBehavior(effectiveImapPop?.popDeleteBehavior ?? 'keep');
      setImapEnabled(effectiveImapPop?.imapEnabled ?? true);
      setImapAutoExpunge(effectiveImapPop?.imapAutoExpunge ?? true);
      setImapExpungeAction(effectiveImapPop?.imapExpungeAction ?? 'archive');
      setImapFolderSizeLimit(effectiveImapPop?.imapFolderSizeLimit ?? 'unlimited');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const handleIdentityChange = (nextId: string) => {
    // 1. Stash current working edits for selectedIdentityId
    if (selectedIdentityId) {
      setIdentityDrafts((prev) => ({
        ...prev,
        [selectedIdentityId]: {
          displayName: signatureName,
          signatureHtml,
        },
      }));
    }

    // 2. Switch to nextId and populate its current values or cached draft
    setSelectedIdentityId(nextId);
    const draft = identityDrafts[nextId];
    if (draft) {
      setSignatureName(draft.displayName);
      setSignatureHtml(draft.signatureHtml);
    } else {
      const found = sortedJmapIdentities.find((i) => i.id === nextId);
      if (found) {
        const savedSig =
          typeof window !== 'undefined'
            ? localStorage.getItem(`revlet_signature_${found.email.toLowerCase()}`) ?? found.htmlSignature ?? ''
            : found.htmlSignature ?? '';
        const savedName =
          typeof window !== 'undefined'
            ? localStorage.getItem(`revlet_display_name_${found.email.toLowerCase()}`) ?? found.name ?? ''
            : found.name ?? '';
        setSignatureName(savedName);
        setSignatureHtml(savedSig);
      }
    }
  };

  const handleSaveAll = async () => {
    setIsSaving(true);
    try {
      // 1. Save general preferences to localStorage and server

      const saved = await updateUserSettings(
        {
          pageSize,
          undoSendSeconds: Number.isFinite(Number(undoSendSeconds)) ? Number(undoSendSeconds) : 5,
          defaultReplyMode: defaultReplyBehavior,
          keyboardShortcuts,
          conversationView,
          newestOnTop,
          desktopNotifications,
          blockedSenders,
          ...(orgImapPopPolicy?.allowUserOverride !== false
            ? {
                imapPop: {
                  popStatus,
                  popDeleteBehavior,
                  imapEnabled,
                  imapAutoExpunge,
                  imapExpungeAction,
                  imapFolderSizeLimit,
                },
              }
            : {}),
        },
        true
      );

      if (!saved) return;

      // 2. Save only modified identity signatures and display names
      const allDrafts = {
        ...identityDrafts,
        ...(selectedIdentityId
          ? { [selectedIdentityId]: { displayName: signatureName, signatureHtml } }
          : {}),
      };


      for (const [idKey, draft] of Object.entries(allDrafts)) {
        const found = sortedJmapIdentities.find((i) => i.id === idKey);
        if (!found) continue;
        const nextName = draft.displayName.trim();
        const nextSig = draft.signatureHtml.trim();
        const emailLower = found.email.toLowerCase();
        const prevName = (
          (typeof window !== 'undefined'
            ? localStorage.getItem(`revlet_display_name_${emailLower}`)
            : null) ??
          found.name ??
          ''
        ).trim();
        const prevSig = (
          (typeof window !== 'undefined'
            ? localStorage.getItem(`revlet_signature_${emailLower}`)
            : null) ??
          found.htmlSignature ??
          ''
        ).trim();

        if (nextName === prevName && nextSig === prevSig) continue;

        await updateIdentityProfile({
          identityId: found.id,
          email: found.email,
          isPrimary: found.isPrimary ?? false,
          aliasId: found.aliasId,
          displayName: nextName,
          signatureHtml: nextSig,
        });
        if (typeof window !== 'undefined') {
          localStorage.setItem(`revlet_signature_${emailLower}`, draft.signatureHtml);
          localStorage.setItem(`revlet_display_name_${emailLower}`, draft.displayName);
        }
      }

      // Notify the app so thread list pagination, shortcuts, and senders update instantly
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('revlet_settings_updated'));
      }

      toast({
        title: 'Settings saved',
        description: 'Your preferences and signatures have been successfully updated.',
      });
      onClose();
    } catch (err: any) {
      toast({
        title: 'Error saving settings',
        description: sanitizeUserError(err, 'Could not save your preferences right now.'),
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdatePassword = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError('Please enter your current password.');
      return;
    }

    if (newPassword.length < 8 || newPassword.length > 128) {
      setPasswordError('New password must be between 8 and 128 characters long.');
      return;
    }

    if (!/[A-Za-z]/.test(newPassword) || !/[\d\W_]/.test(newPassword)) {
      setPasswordError('New password must include at least one letter and one number or symbol.');
      return;
    }

    if (newPassword === currentPassword) {
      setPasswordError('New password must be different from your current password.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }

    setIsUpdatingPassword(true);
    try {
      const res = await security.request('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(sanitizeUserError(data.error, 'Failed to update password.'));
      }
      setPasswordSuccess('Your password has been successfully updated.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast({
        title: 'Password changed',
        description: 'Your mailbox password has been updated.',
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('revlet_settings_updated'));
      }
    } catch (err: any) {
      setPasswordError(sanitizeUserError(err, 'Failed to update password.'));
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const handleAddBlockedSender = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newBlockedSender.trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      toast({
        title: 'Invalid email address',
        description: 'Enter a valid email address to block (e.g. spammer@domain.com).',
        variant: 'destructive',
      });
      return;
    }
    if (!blockedSenders.includes(clean)) {
      const updated = [...blockedSenders, clean];
      if (!await updateUserSettings({ blockedSenders: updated })) return;
      setBlockedSenders(updated);
      setNewBlockedSender('');
      toast({ title: `Blocked ${clean}` });
    } else {
      setNewBlockedSender('');
      toast({ title: `${clean} is already blocked` });
    }
  };

  const handleUnblock = async (email: string) => {
    const updated = blockedSenders.filter((s) => s !== email);
    if (!await updateUserSettings({ blockedSenders: updated })) return;
    setBlockedSenders(updated);
    toast({ title: `Unblocked ${email}` });
  };

  const settingsSections: Array<{
    id: SettingsTab;
    label: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
    group: 'preferences' | 'security';
  }> = [
    {
      id: 'general',
      label: 'General',
      description: 'Reading, sending and notifications',
      icon: Sliders,
      group: 'preferences',
    },
    {
      id: 'accounts',
      label: 'Accounts & Signatures',
      description: 'Sending addresses and signatures',
      icon: User,
      group: 'preferences',
    },
    {
      id: 'snippets',
      label: 'Templates',
      description: 'Reusable snippets you can insert while writing',
      icon: FileText,
      group: 'preferences',
    },
    {
      id: 'filters',
      label: 'Blocking & Filters',
      description: 'Organize incoming mail and blocked senders',
      icon: Shield,
      group: 'preferences',
    },
    {
      id: 'imap-pop',
      label: 'IMAP & POP',
      description: 'POP download, IMAP access and folder limits',
      icon: Server,
      group: 'preferences',
    },
    {
      id: 'signin-security',
      label: 'Sign-in Security',
      description: 'Passkeys, verification codes and account activity',
      icon: KeyRound,
      group: 'security',
    },
    {
      id: 'password',
      label: 'Password',
      description: 'Update your RevletMail account password',
      icon: Lock,
      group: 'security',
    },
    {
      id: 'data-privacy',
      label: 'Your Data with Revlet',
      description: 'Policies, encryption architecture and telemetry',
      icon: Shield,
      group: 'security',
    },
    {
      id: 'app-passwords',
      label: 'App Passwords',
      description: 'Device passwords for IMAP, POP3 and SMTP',
      icon: Smartphone,
      group: 'security',
    },
  ];

  const imapPopDirty =
    orgImapPopPolicy?.allowUserOverride !== false &&
    (popStatus !== (userSettings?.imapPop?.popStatus ?? 'disabled') ||
      popDeleteBehavior !== (userSettings?.imapPop?.popDeleteBehavior ?? 'keep') ||
      imapEnabled !== (userSettings?.imapPop?.imapEnabled ?? true) ||
      imapAutoExpunge !== (userSettings?.imapPop?.imapAutoExpunge ?? true) ||
      imapExpungeAction !== (userSettings?.imapPop?.imapExpungeAction ?? 'archive') ||
      imapFolderSizeLimit !== (userSettings?.imapPop?.imapFolderSizeLimit ?? 'unlimited'));

  const activeSectionMeta = settingsSections.find(section => section.id === activeTab) ?? settingsSections[0];
  const canSaveSettings = generalDirty || identityDirty || filtersDirty || imapPopDirty;
  const showSave = canSaveSettings || activeTab === 'general' || activeTab === 'accounts' || activeTab === 'filters' || activeTab === 'imap-pop';
  const passwordTab = activeTab === 'password';
  const busy = isSaving || isUpdatingPassword;
  const privacyLinks = [
    { label: 'Privacy Policy', detail: 'How RevletMail collects and processes data', href: 'https://revlet.me/privacy/' },
    { label: 'Terms of Service', detail: 'Service terms for using RevletMail', href: 'https://revlet.me/terms/' },
    { label: 'Cookie Policy', detail: 'Essential storage and optional telemetry', href: 'https://revlet.me/cookies/' },
    { label: 'Security Whitepaper', detail: 'Cryptographic architecture, JMAP isolation, and compliance controls', href: 'https://revlet.me/security/whitepaper/' },
  ];

  useEffect(() => {
    if (panelRef.current) panelRef.current.scrollTop = 0;
  }, [activeTab, isOpen]);

  return (
    <Dialog open={isOpen} onOpenChange={open => { if (!open) requestClose(); }}>
      <DialogContent
        aria-describedby={undefined}
        className="inset-0 flex h-[100dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 bg-white p-0 pt-[env(safe-area-inset-top)] text-zinc-950 shadow-none motion-reduce:animate-none sm:rounded-none lg:inset-auto lg:left-1/2 lg:top-1/2 lg:h-[min(820px,calc(100dvh-64px))] lg:w-[calc(100vw-64px)] lg:max-w-[1120px] lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-2xl lg:border lg:border-zinc-200 lg:pt-0 lg:shadow-2xl [&>button]:hidden"
      >
        <header className="flex min-h-16 shrink-0 items-center justify-between gap-3 border-b border-zinc-200 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {mobileView === 'detail' && (
              <Button type="button" size="icon" variant="ghost" aria-label="Back to settings sections"
                className="-ml-2 size-11 shrink-0 lg:hidden"
                onClick={() => {
                  if (!dirtyByTab[activeTab] || window.confirm('Go back and keep these unsaved edits?')) setMobileView('menu');
                }}>
                <ChevronLeft aria-hidden="true" />
              </Button>
            )}
            <DialogTitle className="min-w-0 font-headline text-lg font-semibold tracking-tight">Settings</DialogTitle>
          </div>
          <Button type="button" size="icon" variant="ghost" aria-label="Close settings" className="size-11 shrink-0" onClick={requestClose}>
            <X aria-hidden="true" />
          </Button>
        </header>

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <nav aria-label="Settings sections" className={cn(
            'min-h-0 w-full shrink-0 overflow-y-auto overscroll-contain bg-zinc-50/90 px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 lg:block lg:w-60 lg:border-r lg:border-zinc-200/80 lg:px-3.5',
            mobileView === 'detail' && 'hidden',
          )}>
            {(['preferences', 'security'] as const).map(group => (
              <div key={group} className={cn(group === 'security' ? 'mt-5' : '')}>
                {group === 'security' && (
                  <h2 className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Account &amp; security
                  </h2>
                )}
                <div className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white lg:space-y-0.5 lg:divide-y-0 lg:overflow-visible lg:border-0 lg:bg-transparent">
                  {settingsSections.filter(section => section.group === group).map(section => (
                    <button key={section.id} type="button" aria-current={activeTab === section.id ? 'true' : undefined}
                      onClick={() => switchTab(section.id)}
                      className={cn(
                        'group flex min-h-14 w-full items-center gap-2.5 px-3 py-2 text-left text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-zinc-500 motion-reduce:transition-none lg:min-h-9 lg:rounded-lg lg:py-2',
                        activeTab === section.id && 'lg:bg-zinc-950 lg:text-white lg:hover:bg-zinc-900 lg:hover:text-white',
                      )}>
                      <section.icon className="size-4 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-medium leading-snug">{section.label}</span>
                        <span className="mt-1 block text-xs leading-relaxed text-zinc-500 lg:hidden">{section.description}</span>
                      </span>
                      {(dirtyByTab[section.id] || (section.id === 'imap-pop' && imapPopDirty)) && (
                        <span className="size-2 shrink-0 rounded-full bg-current"><span className="sr-only">Unsaved changes</span></span>
                      )}
                      <ChevronRight className="size-4 shrink-0 text-zinc-400 lg:hidden" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </nav>

          <div className={cn('min-w-0 flex-1 flex-col bg-white', mobileView === 'menu' ? 'hidden lg:flex' : 'flex')}>
            <div ref={panelRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-white">
              <section aria-labelledby="mail-settings-section-title" className="mx-auto max-w-3xl space-y-6 px-5 py-6 text-sm text-zinc-800 sm:px-8 lg:py-7">
                <div className="border-b border-zinc-200/80 pb-4">
                  <h2 id="mail-settings-section-title" className="font-headline text-xl font-semibold leading-tight tracking-tight text-zinc-950">
                    {activeSectionMeta.label}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-500">{activeSectionMeta.description}</p>
                </div>
          {/* 1. GENERAL TAB */}
          {activeTab === 'general' && (
            <div className="space-y-6 max-w-none">
              {/* READING & INBOX */}
              <div className="space-y-2.5">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Reading &amp; Inbox
                </h3>
                <div className="rounded-xl border border-zinc-200/90 bg-white divide-y divide-zinc-200/80">
                  {/* Maximum conversations per page */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4">
                    <div className="space-y-0.5">
                      <Label htmlFor="mail-page-size" className="text-sm font-medium text-zinc-950">
                        Maximum conversations per page
                      </Label>
                      <p id="mail-page-size-help" className="text-xs text-zinc-500 max-w-md leading-relaxed">
                        Sets the list limit per page. Counts individual messages when Conversation view is off.
                      </p>
                    </div>
                    <div className="relative inline-flex items-center shrink-0">
                      <select
                        id="mail-page-size"
                        aria-describedby="mail-page-size-help"
                        value={pageSize}
                        onChange={(e) => setPageSize(normalizeMailPageSize(Number(e.target.value)))}
                        className="h-9 min-w-[116px] pl-3 pr-9 appearance-none rounded-lg border border-zinc-200 bg-white text-xs font-medium text-zinc-900 focus:outline-none focus:border-zinc-400 cursor-pointer"
                      >
                        {MAIL_PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  {/* Conversation view + inset Show newest messages on top */}
                  <div className="px-5 py-4 space-y-3">
                    <div className="flex items-center justify-between gap-4">
                      <div className="space-y-0.5">
                        <div className="text-sm font-medium text-zinc-950">Conversation view</div>
                        <p className="text-xs text-zinc-500">
                          Group related replies together into single threads in your inbox.
                        </p>
                      </div>
                      <Switch
                        checked={conversationView}
                        onCheckedChange={(checked: boolean) => setConversationView(checked)}
                        aria-label="Conversation view"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-4 rounded-lg border border-zinc-200/70 bg-zinc-50/90 px-4 py-3">
                      <div className="space-y-0.5">
                        <div className="text-xs font-medium text-zinc-900">Show newest messages on top</div>
                        <p className="text-xs text-zinc-500">
                          Order replies from newest to oldest inside open threads.
                        </p>
                      </div>
                      <Switch
                        checked={newestOnTop}
                        disabled={!conversationView}
                        onCheckedChange={(checked: boolean) => setNewestOnTop(checked)}
                        aria-label="Show newest messages on top"
                      />
                    </div>
                  </div>

                  {/* Desktop notifications */}
                  <div className="flex items-center justify-between gap-4 px-5 py-4">
                    <div className="space-y-0.5">
                      <div className="text-sm font-medium text-zinc-950">Desktop notifications</div>
                      <p className="text-xs text-zinc-500">
                        Browser alerts for new incoming mail.
                      </p>
                    </div>
                    <Switch
                      checked={desktopNotifications}
                      onCheckedChange={async (checked: boolean) => {
                        if (checked && typeof window !== 'undefined' && 'Notification' in window) {
                          const perm = await Notification.requestPermission();
                          if (perm !== 'granted') {
                            toast({
                              title: 'Notification permission denied',
                              description: 'Allow notifications in your browser settings to enable desktop alerts.',
                              variant: 'destructive',
                            });
                            setDesktopNotifications(false);
                            void updateUserSettings({ desktopNotifications: false });
                            return;
                          }
                        }
                        setDesktopNotifications(checked);
                        void updateUserSettings({ desktopNotifications: checked });
                      }}
                      aria-label="Desktop notifications"
                    />
                  </div>
                </div>
              </div>

              {/* SENDING & SHORTCUTS */}
              <div className="space-y-2.5">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Sending &amp; Shortcuts
                </h3>
                <div className="rounded-xl border border-zinc-200/90 bg-white divide-y divide-zinc-200/80">
                  {/* Undo Send */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4">
                    <div className="space-y-0.5">
                      <div className="text-sm font-medium text-zinc-950">Undo Send</div>
                      <p className="text-xs text-zinc-500">
                        Cancellation window available immediately after clicking send.
                      </p>
                    </div>
                    <div className="relative inline-flex items-center shrink-0">
                      <select
                        aria-label="Undo Send window"
                        value={undoSendSeconds}
                        onChange={(e) => setUndoSendSeconds(e.target.value)}
                        className="h-9 min-w-[128px] pl-3 pr-9 appearance-none rounded-lg border border-zinc-200 bg-white text-xs font-medium text-zinc-900 focus:outline-none focus:border-zinc-400 cursor-pointer"
                      >
                        <option value="5">5 seconds</option>
                        <option value="10">10 seconds</option>
                        <option value="20">20 seconds</option>
                        <option value="30">30 seconds</option>
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  {/* Default reply behavior */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4">
                    <div className="space-y-0.5">
                      <div className="text-sm font-medium text-zinc-950">Default reply behavior</div>
                      <p className="text-xs text-zinc-500">
                        Choose whether replying defaults to the sender or all recipients.
                      </p>
                    </div>
                    <div className="inline-flex shrink-0 items-center rounded-lg border border-zinc-200 bg-zinc-100/80 p-0.5">
                      <button
                        type="button"
                        onClick={() => setDefaultReplyBehavior('reply')}
                        className={cn(
                          'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                          defaultReplyBehavior === 'reply'
                            ? 'bg-white text-zinc-950 shadow-2xs'
                            : 'text-zinc-600 hover:text-zinc-950'
                        )}
                      >
                        Reply
                      </button>
                      <button
                        type="button"
                        onClick={() => setDefaultReplyBehavior('reply_all')}
                        className={cn(
                          'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                          defaultReplyBehavior === 'reply_all'
                            ? 'bg-white text-zinc-950 shadow-2xs'
                            : 'text-zinc-600 hover:text-zinc-950'
                        )}
                      >
                        Reply all
                      </button>
                    </div>
                  </div>

                  {/* Keyboard shortcuts */}
                  <div className="flex items-start justify-between gap-4 px-5 py-4">
                    <div className="space-y-2">
                      <div className="space-y-0.5">
                        <div className="text-sm font-medium text-zinc-950">Keyboard shortcuts</div>
                        <p className="text-xs text-zinc-500">Navigate and act with single keys.</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600">
                        <span className="inline-flex items-center gap-1">
                          <kbd className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[11px] text-zinc-800">j</kbd>
                          <kbd className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[11px] text-zinc-800">k</kbd>
                          <span>navigate</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <kbd className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[11px] text-zinc-800">e</kbd>
                          <span>archive</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <kbd className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[11px] text-zinc-800">r</kbd>
                          <span>reply</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <kbd className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[11px] text-zinc-800">s</kbd>
                          <span>star</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <kbd className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[11px] text-zinc-800">?</kbd>
                          <span>all shortcuts</span>
                        </span>
                      </div>
                    </div>
                    <Switch
                      checked={keyboardShortcuts}
                      onCheckedChange={(checked: boolean) => {
                        setKeyboardShortcuts(checked);
                        void updateUserSettings({ keyboardShortcuts: checked });
                      }}
                      aria-label="Keyboard shortcuts"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2. ACCOUNTS & SIGNATURES TAB */}
          {activeTab === 'accounts' && (
            <div className="space-y-2.5">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Identity &amp; Signature
              </h3>
              <div className="rounded-xl border border-zinc-200/90 bg-white p-5 space-y-5 divide-y divide-zinc-200/80">
                <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-medium text-zinc-950 text-sm">Send Mail As</h3>
                    <p className="text-xs text-zinc-500">
                      Select which address to configure display name and signature for.
                    </p>
                  </div>
                  <div className="relative inline-flex items-center max-w-full">
                    <select
                      value={selectedIdentityId}
                      onChange={(e) => handleIdentityChange(e.target.value)}
                      className="h-10 max-w-full pl-3 pr-9 appearance-none rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-zinc-900 cursor-pointer shadow-2xs truncate"
                    >
                      {sortedJmapIdentities.map((id) => (
                        <option key={id.id} value={id.id}>
                          {id.email} {id.isPrimary ? '(Default)' : ''}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>

                {/* Display Name */}
                <div className="space-y-1.5 pt-2">
                  <Label className="text-xs font-semibold text-slate-800">
                    Sender Display Name:
                  </Label>
                  <Input
                    type="text"
                    value={signatureName}
                    onChange={(e) => setSignatureName(e.target.value)}
                    placeholder="e.g. John Doe"
                    className="h-10 bg-white"
                  />
                </div>

                {/* Signature Editor */}
                <div className="space-y-1.5 pt-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold text-slate-800">
                      Email Signature:
                    </Label>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-slate-400">
                        Automatically appended to outgoing emails (supports HTML)
                      </span>
                      {signatureHtml && (
                        <button
                          type="button"
                          onClick={() => setSignatureHtml('')}
                          className="text-[11px] font-medium text-rose-600 hover:underline"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                  <Textarea
                    value={signatureHtml}
                    onChange={(e) => setSignatureHtml(e.target.value)}
                    placeholder="Enter your email signature or HTML..."
                    rows={5}
                    className="text-xs font-mono bg-white resize-y"
                  />
                  {signatureHtml.trim() && (
                    <div className="mt-2 rounded-lg border border-slate-200 bg-white p-3 space-y-1">
                      <div className="text-[11px] font-semibold  text-slate-400">
                        Signature Preview
                      </div>
                      <div
                        className="text-xs text-slate-700 prose prose-sm max-w-none"
                        dangerouslySetInnerHTML={{
                          __html: sanitizeEmailHtml(
                            signatureHtml.includes('<')
                              ? signatureHtml
                              : signatureHtml.replace(/\n/g, '<br />')
                          ),
                        }}
                      />
                    </div>
                )}
              </div>
              </div>
              </div>
            </div>
          )}

          {/* 3. SNIPPETS & TEMPLATES TAB */}
          {activeTab === 'snippets' && (
            <div className="space-y-2.5">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Reusable Templates
              </h3>
              <div className="rounded-xl border border-zinc-200/90 bg-white p-5 space-y-5 divide-y divide-zinc-200/80">
                <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-medium text-zinc-950 text-sm">Custom Snippets &amp; Templates</h3>
                  <p className="text-xs text-zinc-500">
                    Create reusable response snippets with dynamic variables. Access them directly in the compose window.
                  </p>
                </div>
                {editingSnippetId && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setEditingSnippetId(null);
                      setSnippetTitle('');
                      setSnippetBody('');
                    }}
                    className="h-7 text-xs bg-white text-slate-600"
                  >
                    + New Snippet
                  </Button>
                )}
              </div>

              {/* Snippet Editor Card */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200/80 space-y-3.5">
                <div className="font-semibold text-slate-800 text-xs flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-slate-600" />
                  <span>{editingSnippetId ? 'Edit Snippet' : 'Create New Snippet'}</span>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Snippet Title</Label>
                  <Input
                    value={snippetTitle}
                    onChange={(e) => setSnippetTitle(e.target.value)}
                    placeholder="e.g. Follow-up on Inquiry"
                    className="h-10 bg-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label className="text-xs font-semibold text-slate-700">Template Content (Rich HTML)</Label>
                    <div className="flex items-center gap-1 text-[11px] text-slate-500">
                      <span>Click to insert:</span>
                      <button
                        type="button"
                        onClick={() => insertSnippetVariable('{{first_name}}')}
                        className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 font-mono text-[11px] border border-slate-200 cursor-pointer"
                      >
                        {"{{first_name}}"}
                      </button>
                      <button
                        type="button"
                        onClick={() => insertSnippetVariable('{{my_name}}')}
                        className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 font-mono text-[11px] border border-slate-200 cursor-pointer"
                      >
                        {"{{my_name}}"}
                      </button>
                      <button
                        type="button"
                        onClick={() => insertSnippetVariable('{{date}}')}
                        className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 font-mono text-[11px] border border-slate-200 cursor-pointer"
                      >
                        {"{{date}}"}
                      </button>
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white overflow-hidden focus-within:ring-2 focus-within:ring-zinc-900/10 focus-within:border-zinc-400">
                    <div className="flex items-center gap-0.5 px-2 py-1 border-b border-slate-100 bg-slate-50/80">
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          execSnippetFormat('bold');
                        }}
                        className="p-1.5 rounded hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 transition-colors"
                        title="Bold"
                        aria-label="Bold"
                      >
                        <Bold className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          execSnippetFormat('italic');
                        }}
                        className="p-1.5 rounded hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 transition-colors"
                        title="Italic"
                        aria-label="Italic"
                      >
                        <Italic className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          execSnippetFormat('underline');
                        }}
                        className="p-1.5 rounded hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 transition-colors"
                        title="Underline"
                        aria-label="Underline"
                      >
                        <Underline className="w-3.5 h-3.5" />
                      </button>
                      <div className="w-px h-3.5 bg-slate-200 mx-1" />
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          execSnippetFormat('insertUnorderedList');
                        }}
                        className="p-1.5 rounded hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 transition-colors"
                        title="Bulleted list"
                        aria-label="Bulleted list"
                      >
                        <List className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          execSnippetFormat('insertOrderedList');
                        }}
                        className="p-1.5 rounded hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 transition-colors"
                        title="Numbered list"
                        aria-label="Numbered list"
                      >
                        <ListOrdered className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleInsertSnippetLink();
                        }}
                        className="p-1.5 rounded hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 transition-colors"
                        title="Insert link"
                        aria-label="Insert link"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          execSnippetFormat('removeFormat');
                        }}
                        className="p-1.5 rounded hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 transition-colors"
                        title="Clear formatting"
                        aria-label="Clear formatting"
                      >
                        <RemoveFormatting className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div
                      ref={snippetEditorRef}
                      contentEditable
                      suppressContentEditableWarning
                      onPaste={(event) => {
                        event.preventDefault();
                        document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
                      }}
                      onInput={syncSnippetEditor}
                      onBlur={syncSnippetEditor}
                      data-placeholder="Hi {{first_name}}, thank you for reaching out..."
                      className="min-h-[120px] max-h-56 overflow-y-auto px-3 py-2 text-xs text-slate-800 leading-relaxed outline-none prose prose-sm max-w-none [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:text-blue-600 [&_a]:underline empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  {editingSnippetId && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditingSnippetId(null);
                        setSnippetTitle('');
                        setSnippetEditorContent('');
                      }}
                      className="h-7 text-xs text-slate-600"
                    >
                      Cancel
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSaveSnippet}
                    className="h-7 px-3.5 text-xs bg-zinc-950 hover:bg-zinc-800 text-white font-medium rounded-lg"
                  >
                    {editingSnippetId ? 'Update Snippet' : 'Save Snippet'}
                  </Button>
                </div>
              </div>

              {/* Saved Snippets List */}
              <div className="space-y-2">
                <div className="font-semibold text-slate-900 text-xs">
                  Your Saved Snippets ({snippets.length})
                </div>
                {snippets.length === 0 ? (
                  <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 text-slate-400 text-xs">
                    No custom snippets yet. Create one above to speed up email drafting.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2">
                    {snippets.map((snip) => (
                      <div
                        key={snip.id}
                        className="p-3 bg-white border border-slate-200 rounded-xl flex items-start justify-between gap-3 shadow-2xs hover:border-slate-300 transition-colors"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="font-semibold text-slate-900 text-xs flex items-center gap-2">
                            <FileText className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                            <span className="truncate">{snip.title}</span>
                          </div>
                          <div
                            className="text-[11px] text-slate-600 line-clamp-3 leading-relaxed [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-decimal [&_ol]:pl-4 [&_a]:text-blue-600 [&_a]:underline"
                            dangerouslySetInnerHTML={{
                              __html: toSnippetHtml(snip.body),
                            }}
                          />
                        </div>
                        <div className="flex items-center gap-1 shrink-0 pt-0.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                              setEditingSnippetId(snip.id);
                              setSnippetTitle(snip.title);
                              setSnippetEditorContent(snip.body);
                            }}
                            className="h-7 w-7 text-slate-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg"
                            title="Edit snippet"
                            aria-label={`Edit snippet ${snip.title}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDeleteSnippet(snip.id)}
                            className="h-7 w-7 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                            title="Delete snippet"
                            aria-label={`Delete snippet ${snip.title}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
          )}

          {/* 7. PASSWORD TAB */}
          {activeTab === 'password' && (
            <div className="space-y-2.5 max-w-xl">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Account Password
              </h3>
              <div className="rounded-xl border border-zinc-200/90 bg-white p-5 space-y-5 divide-y divide-zinc-200/80">
                <div className="space-y-1">
                <h3 className="font-medium text-zinc-950 text-sm">Change Mailbox Password</h3>
                <p className="text-xs text-zinc-500">
                  Update the password you use to sign in to RevletMail. New password must be at least 8 characters long.
                </p>
              </div>

              {passwordError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200/80 flex items-start gap-2.5 text-xs text-rose-800 animate-in fade-in">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="leading-relaxed flex-1">{passwordError}</div>
                </div>
              )}

              {passwordSuccess && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200/80 flex items-start gap-2.5 text-xs text-emerald-800 animate-in fade-in">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="leading-relaxed flex-1">{passwordSuccess}</div>
                </div>
              )}

              <form onSubmit={handleUpdatePassword} className="space-y-4 pt-1">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-800">Current Password</Label>
                  <div className="relative">
                    <Input
                      type={showCurrentPass ? 'text' : 'password'}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter current password"
                      className="h-10 bg-white pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPass(!showCurrentPass)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showCurrentPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-800">New Password</Label>
                  <div className="relative">
                    <Input
                      type={showNewPass ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="h-10 bg-white pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPass(!showNewPass)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showNewPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <div className="pt-1 space-y-1 text-[11px]">
                    <div className={cn('flex items-center gap-1.5', newPassword.length >= 8 && newPassword.length <= 128 ? 'text-emerald-600' : 'text-slate-400')}>
                      <Check className="w-3 h-3" />
                      <span>8–128 characters</span>
                    </div>
                    <div className={cn('flex items-center gap-1.5', /[A-Za-z]/.test(newPassword) && /[\d\W_]/.test(newPassword) ? 'text-emerald-600' : 'text-slate-400')}>
                      <Check className="w-3 h-3" />
                      <span>At least one letter and one number or symbol</span>
                    </div>
                    {newPassword.length > 0 && currentPassword.length > 0 && newPassword === currentPassword && (
                      <div className="text-rose-600">Must be different from your current password</div>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-800">Confirm New Password</Label>
                  <div className="relative">
                    <Input
                      type={showConfirmPass ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      className="h-10 bg-white pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPass(!showConfirmPass)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showConfirmPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

              </form>
              </div>
            </div>
          )}

          {/* 4. FILTERS & BLOCKED SENDERS TAB */}
          {activeTab === 'filters' && (
            <div className="space-y-6">
              <div className="space-y-2.5">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Blocked Senders
                </h3>
                <div className="rounded-xl border border-zinc-200/90 bg-white p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-medium text-zinc-950 text-sm">Blocked addresses</h3>
                    <p className="text-xs text-zinc-500">
                      New messages from these addresses go to Spam.
                    </p>
                  </div>
                </div>

                <form onSubmit={handleAddBlockedSender} className="flex gap-2">
                  <Input
                    type="email"
                    value={newBlockedSender}
                    onChange={(e) => setNewBlockedSender(e.target.value)}
                    placeholder="Enter email to block (e.g. spammer@example.com)..."
                    className="h-10 min-w-0 flex-1 bg-white"
                  />
                  <Button type="submit" size="sm" className="h-10 shrink-0 px-3 gap-1.5 bg-slate-900 hover:bg-slate-800 text-white">
                    <Plus className="w-3.5 h-3.5" />
                    Block
                  </Button>
                </form>

                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white overflow-hidden shadow-2xs">
                  {blockedSenders.length === 0 ? (
                    <div className="p-4 text-center text-slate-400 text-xs">
                      No blocked senders. You can block senders above.
                    </div>
                  ) : (
                    blockedSenders.map((email) => (
                      <div
                        key={email}
                        className="flex items-center justify-between p-2.5 text-xs hover:bg-slate-50 transition-colors"
                      >
                        <span className="font-mono text-slate-700 font-medium">{email}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleUnblock(email)}
                          className="h-7 px-2 text-rose-600 hover:text-rose-800 hover:bg-rose-50 text-xs"
                        >
                          <Trash2 className="w-3.5 h-3.5 mr-1" />
                          Unblock
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </div>
              </div>

              {/* Filter Rules Section */}
              <div className="space-y-2.5">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Automation &amp; Rules
                </h3>
                <div className="rounded-xl border border-zinc-200/90 bg-white px-5 py-4 flex items-center justify-between gap-4">
                <div>
                  <h4 className="font-medium text-zinc-950 text-sm">Email Filter Rules</h4>
                  <p className="text-xs text-zinc-500">
                    Configure automatic rules to filter, star, or organize incoming mail.
                  </p>
                </div>
                {onOpenRules && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onOpenRules();
                    }}
                    className="h-8 text-xs font-medium border-zinc-200 text-zinc-900 hover:bg-zinc-50 gap-1.5"
                  >
                    <Sliders className="w-3.5 h-3.5 text-zinc-700" />
                    <span>Open Filter Rule Builder</span>
                  </Button>
                )}
              </div>
              </div>
          </div>
          )}

          {/* 5. IMAP & POP TAB */}
          {activeTab === 'imap-pop' && (() => {
            const orgLocked = orgImapPopPolicy?.externalClientsEnabled === false || orgImapPopPolicy?.allowUserOverride === false;
            return (
              <div className="space-y-6 max-w-none">
                {orgImapPopPolicy?.externalClientsEnabled === false && (
                  <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-xs text-zinc-700">
                    <span className="font-semibold text-zinc-950">Disabled by organization:</span>{' '}
                    Your organization administrator has disabled external IMAP and POP mail clients. Contact your administrator to re-enable external access.
                  </div>
                )}

                {orgImapPopPolicy?.externalClientsEnabled !== false && orgImapPopPolicy?.allowUserOverride === false && (
                  <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-xs text-zinc-700">
                    <span className="font-semibold text-zinc-950">Managed by organization:</span>{' '}
                    IMAP &amp; POP settings are locked to your organization&apos;s defaults and cannot be changed per account.
                  </div>
                )}

                {/* POP download */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">POP download</h3>
                    <a
                      href="https://revlet.me/docs/mailconfiguration#pop"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-950 underline underline-offset-4"
                    >
                      <span>Learn more</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </a>
                  </div>
                  <div className="rounded-xl border border-zinc-200/90 bg-white p-5 space-y-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-medium text-zinc-950">POP3 access &amp; retention</h4>
                      <p className="text-xs text-zinc-500 mt-0.5">
                        Download your RevletMail messages into desktop or third-party mail clients over POP3.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3 pl-0.5">
                    <div className="space-y-2">
                      <div className="text-xs font-medium text-zinc-700">1. Status:</div>
                      <div className="space-y-2 pl-2">
                        <label className={cn('flex items-center gap-2.5 text-sm', orgLocked ? 'text-zinc-400 cursor-not-allowed' : 'text-zinc-800 cursor-pointer')}>
                          <input
                            type="radio"
                            name="popStatus"
                            value="disabled"
                            checked={popStatus === 'disabled'}
                            disabled={orgLocked}
                            onChange={() => setPopStatus('disabled')}
                            className="h-3.5 w-3.5 accent-zinc-900"
                          />
                          <span>POP is disabled</span>
                        </label>
                        <label className={cn('flex items-center gap-2.5 text-sm', orgLocked ? 'text-zinc-400 cursor-not-allowed' : 'text-zinc-800 cursor-pointer')}>
                          <input
                            type="radio"
                            name="popStatus"
                            value="all"
                            checked={popStatus === 'all'}
                            disabled={orgLocked}
                            onChange={() => setPopStatus('all')}
                            className="h-3.5 w-3.5 accent-zinc-900"
                          />
                          <span>Enable POP for all mail <span className="text-xs text-zinc-500">(even mail that has already been downloaded)</span></span>
                        </label>
                        <label className={cn('flex items-center gap-2.5 text-sm', orgLocked ? 'text-zinc-400 cursor-not-allowed' : 'text-zinc-800 cursor-pointer')}>
                          <input
                            type="radio"
                            name="popStatus"
                            value="from_now"
                            checked={popStatus === 'from_now'}
                            disabled={orgLocked}
                            onChange={() => setPopStatus('from_now')}
                            className="h-3.5 w-3.5 accent-zinc-900"
                          />
                          <span>Enable POP for mail that arrives from now on</span>
                        </label>
                      </div>
                    </div>

                    <div className="space-y-2 pt-1">
                      <label htmlFor="pop-delete-behavior" className="block text-xs font-medium text-zinc-700">
                        2. When messages are accessed with POP
                      </label>
                      <div className="pl-2">
                        <select
                          id="pop-delete-behavior"
                          value={popDeleteBehavior}
                          disabled={orgLocked || popStatus === 'disabled'}
                          onChange={(e) => setPopDeleteBehavior(e.target.value as 'keep' | 'mark_read' | 'archive' | 'delete')}
                          className="h-9 w-full max-w-sm rounded-md border border-zinc-200 bg-white px-3 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 disabled:cursor-not-allowed disabled:bg-zinc-50 disabled:text-zinc-400"
                        >
                          <option value="keep">keep RevletMail&apos;s copy in the Inbox</option>
                          <option value="mark_read">mark RevletMail&apos;s copy as read</option>
                          <option value="archive">archive RevletMail&apos;s copy</option>
                          <option value="delete">delete RevletMail&apos;s copy</option>
                        </select>
                      </div>
                    </div>

                    <div className="pt-1 text-xs text-zinc-600">
                      <span>3. Configure your email client (e.g. Outlook, Apple Mail, Thunderbird) — </span>
                      <a
                        href="https://revlet.me/docs/mailconfiguration#pop"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 font-medium text-zinc-900 hover:underline underline-offset-4"
                      >
                        <span>Configuration instructions</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                  </div>
                </div>

                {/* IMAP access */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">IMAP access</h3>
                    <a
                      href="https://revlet.me/docs/mailconfiguration#imap"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-950 underline underline-offset-4"
                    >
                      <span>Learn more</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </a>
                  </div>
                  <div className="rounded-xl border border-zinc-200/90 bg-white p-5 space-y-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-medium text-zinc-950">Two-way IMAP synchronization</h4>
                      <p className="text-xs text-zinc-500 mt-0.5">
                        Access RevletMail from other clients using IMAP.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-4 pl-0.5">
                    <div className="space-y-2">
                      <div className="text-xs font-medium text-zinc-700">Status:</div>
                      <div className="flex flex-wrap gap-5 pl-2">
                        <label className={cn('flex items-center gap-2 text-sm', orgLocked ? 'text-zinc-400 cursor-not-allowed' : 'text-zinc-800 cursor-pointer')}>
                          <input
                            type="radio"
                            name="imapEnabled"
                            checked={imapEnabled === true}
                            disabled={orgLocked}
                            onChange={() => setImapEnabled(true)}
                            className="h-3.5 w-3.5 accent-zinc-900"
                          />
                          <span>Enable IMAP</span>
                        </label>
                        <label className={cn('flex items-center gap-2 text-sm', orgLocked ? 'text-zinc-400 cursor-not-allowed' : 'text-zinc-800 cursor-pointer')}>
                          <input
                            type="radio"
                            name="imapEnabled"
                            checked={imapEnabled === false}
                            disabled={orgLocked}
                            onChange={() => setImapEnabled(false)}
                            className="h-3.5 w-3.5 accent-zinc-900"
                          />
                          <span>Disable IMAP</span>
                        </label>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-medium text-zinc-700">When I mark a message in IMAP as deleted:</div>
                      <div className="space-y-2 pl-2">
                        <label className={cn('flex items-center gap-2.5 text-sm', orgLocked || !imapEnabled ? 'text-zinc-400 cursor-not-allowed' : 'text-zinc-800 cursor-pointer')}>
                          <input
                            type="radio"
                            name="imapAutoExpunge"
                            checked={imapAutoExpunge === true}
                            disabled={orgLocked || !imapEnabled}
                            onChange={() => setImapAutoExpunge(true)}
                            className="h-3.5 w-3.5 accent-zinc-900"
                          />
                          <span>Auto-Expunge on — Immediately update the server. <span className="text-xs text-zinc-500">(default)</span></span>
                        </label>
                        <label className={cn('flex items-center gap-2.5 text-sm', orgLocked || !imapEnabled ? 'text-zinc-400 cursor-not-allowed' : 'text-zinc-800 cursor-pointer')}>
                          <input
                            type="radio"
                            name="imapAutoExpunge"
                            checked={imapAutoExpunge === false}
                            disabled={orgLocked || !imapEnabled}
                            onChange={() => setImapAutoExpunge(false)}
                            className="h-3.5 w-3.5 accent-zinc-900"
                          />
                          <span>Auto-Expunge off — Wait for the client to update the server.</span>
                        </label>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-medium text-zinc-700">
                        When a message is marked as deleted and expunged from the last visible IMAP folder:
                      </div>
                      <div className="space-y-2 pl-2">
                        <label className={cn('flex items-center gap-2.5 text-sm', orgLocked || !imapEnabled || imapAutoExpunge ? 'text-zinc-400 cursor-not-allowed' : 'text-zinc-800 cursor-pointer')}>
                          <input
                            type="radio"
                            name="imapExpungeAction"
                            value="archive"
                            checked={imapExpungeAction === 'archive'}
                            disabled={orgLocked || !imapEnabled || imapAutoExpunge}
                            onChange={() => setImapExpungeAction('archive')}
                            className="h-3.5 w-3.5 accent-zinc-900"
                          />
                          <span>Archive the message <span className="text-xs text-zinc-500">(default)</span></span>
                        </label>
                        <label className={cn('flex items-center gap-2.5 text-sm', orgLocked || !imapEnabled || imapAutoExpunge ? 'text-zinc-400 cursor-not-allowed' : 'text-zinc-800 cursor-pointer')}>
                          <input
                            type="radio"
                            name="imapExpungeAction"
                            value="trash"
                            checked={imapExpungeAction === 'trash'}
                            disabled={orgLocked || !imapEnabled || imapAutoExpunge}
                            onChange={() => setImapExpungeAction('trash')}
                            className="h-3.5 w-3.5 accent-zinc-900"
                          />
                          <span>Move the message to the Trash</span>
                        </label>
                        <label className={cn('flex items-center gap-2.5 text-sm', orgLocked || !imapEnabled || imapAutoExpunge ? 'text-zinc-400 cursor-not-allowed' : 'text-zinc-800 cursor-pointer')}>
                          <input
                            type="radio"
                            name="imapExpungeAction"
                            value="delete_forever"
                            checked={imapExpungeAction === 'delete_forever'}
                            disabled={orgLocked || !imapEnabled || imapAutoExpunge}
                            onChange={() => setImapExpungeAction('delete_forever')}
                            className="h-3.5 w-3.5 accent-zinc-900"
                          />
                          <span>Immediately delete the message forever</span>
                        </label>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-medium text-zinc-700">Folder size limits</div>
                      <div className="space-y-2 pl-2">
                        <label className={cn('flex items-center gap-2.5 text-sm', orgLocked || !imapEnabled ? 'text-zinc-400 cursor-not-allowed' : 'text-zinc-800 cursor-pointer')}>
                          <input
                            type="radio"
                            name="imapFolderLimitMode"
                            checked={imapFolderSizeLimit === 'unlimited'}
                            disabled={orgLocked || !imapEnabled}
                            onChange={() => setImapFolderSizeLimit('unlimited')}
                            className="h-3.5 w-3.5 accent-zinc-900"
                          />
                          <span>Do not limit the number of messages in an IMAP folder <span className="text-xs text-zinc-500">(default)</span></span>
                        </label>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <label className={cn('flex items-center gap-2.5 text-sm', orgLocked || !imapEnabled ? 'text-zinc-400 cursor-not-allowed' : 'text-zinc-800 cursor-pointer')}>
                            <input
                              type="radio"
                              name="imapFolderLimitMode"
                              checked={imapFolderSizeLimit !== 'unlimited'}
                              disabled={orgLocked || !imapEnabled}
                              onChange={() => setImapFolderSizeLimit(1000)}
                              className="h-3.5 w-3.5 accent-zinc-900"
                            />
                            <span>Limit IMAP folders to contain no more than this many messages</span>
                          </label>
                          <select
                            aria-label="IMAP folder size limit"
                            value={imapFolderSizeLimit === 'unlimited' ? 1000 : imapFolderSizeLimit}
                            disabled={orgLocked || !imapEnabled || imapFolderSizeLimit === 'unlimited'}
                            onChange={(e) => setImapFolderSizeLimit(Number(e.target.value) as 1000 | 2000 | 5000 | 10000)}
                            className="h-8 rounded-md border border-zinc-200 bg-white px-2.5 text-xs font-mono text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 disabled:cursor-not-allowed disabled:bg-zinc-50 disabled:text-zinc-400"
                          >
                            <option value={1000}>1,000</option>
                            <option value={2000}>2,000</option>
                            <option value={5000}>5,000</option>
                            <option value={10000}>10,000</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    <div className="pt-1 text-xs text-zinc-600">
                      <span>Configure your email client (e.g. Outlook, Thunderbird, iPhone) — </span>
                      <a
                        href="https://revlet.me/docs/mailconfiguration#imap"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 font-medium text-zinc-900 hover:underline underline-offset-4"
                      >
                        <span>Configuration instructions</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* 5. APP PASSWORDS TAB */}
          {activeTab === 'app-passwords' && (
            <div className="space-y-2.5 max-w-none">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Device Passwords &amp; Client Setup
                </h3>
                <a
                  href="https://revlet.me/docs/mailconfiguration#app-passwords"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-950 underline underline-offset-4"
                >
                  <span>Configuration guide</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              </div>
              <div className="rounded-xl border border-zinc-200/90 bg-white p-5 space-y-4">
                {currentUser?.email && <DevicePasswords key={currentUser.email} email={currentUser.email} />}
              </div>
            </div>
          )}

          {/* 6. SIGN-IN SECURITY TAB */}
          {activeTab === 'signin-security' && (
            <div className="space-y-5 max-w-none">
              {mfaLoading ? (
                <div className="space-y-4">
                  {Array.from({ length: 3 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="p-4 rounded-xl border border-slate-200 flex items-center justify-between gap-4 animate-pulse"
                    >
                      <div className="space-y-2 flex-1">
                        <div className="h-4 w-40 rounded bg-slate-200" />
                        <div className="h-3 w-64 rounded bg-slate-100" />
                      </div>
                      <div className="h-8 w-24 rounded-lg bg-slate-200 shrink-0" />
                    </div>
                  ))}
                </div>
              ) : (
                <>
              {/* 2-Step Verification Overview Banner */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-zinc-900" />
                    <span className="font-semibold text-xs text-slate-900">2-Step Verification</span>
                    <span
                      className={cn(
                        'px-2 py-0.5 rounded-full text-[11px] font-semibold',
                        mfaTotpEnabled || mfaPasskeys.length > 0 || mfaSecondaryVerified
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-700'
                      )}
                    >
                      {mfaTotpEnabled || mfaPasskeys.length > 0 || mfaSecondaryVerified ? 'On' : 'Off'}
                    </span>
                    {mfaEnforced && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">
                        Required by Organization
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Protect your RevletMail account with an authenticator app, passkeys, recovery email, and single-use backup codes.
                  </p>
                </div>
                <div className="text-[11px] font-medium text-slate-600">
                  {[mfaTotpEnabled, mfaPasskeys.length > 0, mfaSecondaryVerified].filter(Boolean).length} active method(s)
                </div>
              </div>

              {/* Authenticator App */}
              <div className="p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-slate-700" />
                    <span className="font-semibold text-xs text-slate-900">Authenticator App</span>
                  </div>
                  <span
                    className={cn(
                      'text-[11px] font-medium px-2 py-0.5 rounded-full',
                      mfaTotpEnabled ? 'bg-emerald-50 text-emerald-700' : 'text-slate-600'
                    )}
                  >
                    {mfaTotpEnabled ? 'Enrolled' : 'Not enrolled'}
                  </span>
                </div>
                {mfaTotpEnabled && !mfaTotpDisableMode && (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-500">
                      6-digit time-based verification codes are active.
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setMfaTotpDisableMode(true);
                      }}
                      className="h-7 px-2.5 text-[11px] text-rose-600 border-rose-200 hover:bg-rose-50"
                    >
                      Disable Authenticator
                    </Button>
                  </div>
                )}
                {mfaTotpEnabled && mfaTotpDisableMode && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      onClick={async () => {
                        const res = await security.request('/api/auth/mfa', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ action: 'totp_disable' }),
                        });
                        const d = await res.json();
                        if (d.ok) {
                          setMfaTotpDisableMode(false);
                          toast({ title: 'Authenticator App disabled' });
                          loadMfa();
                        } else {
                          toast({ title: sanitizeUserError(d.error, 'Could not disable Authenticator'), variant: 'destructive' });
                        }
                      }}
                      className="h-8 text-xs"
                    >
                      Confirm Disable
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setMfaTotpDisableMode(false);
                      }}
                      className="h-8 text-xs"
                    >
                      Cancel
                    </Button>
                  </div>
                )}
                {!mfaTotpEnabled && !mfaTotpSecret && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      const res = await security.request('/api/auth/mfa', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ action: 'totp_setup' }),
                      });
                      const d = await res.json();
                      if (d.ok) {
                        setMfaTotpSecret(d.secret);
                        setMfaTotpUri(d.otpauthUri);
                      }
                    }}
                  >
                    Setup Authenticator App
                  </Button>
                )}
                {mfaTotpSecret && (
                  <div className="space-y-3 pt-3 border-t border-slate-100">
                    <p className="text-xs text-slate-600">
                      Scan this QR code with your authenticator app, or enter the key manually:
                    </p>
                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                      {mfaTotpQr && (
                        <div className="p-2 rounded-lg bg-white border border-slate-200 shrink-0">
                          <img src={mfaTotpQr} alt="Authenticator QR Code" className="w-36 h-36" />
                        </div>
                      )}
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="text-[11px] font-medium text-slate-600">Setup Key</div>
                        <div className="p-2 rounded bg-slate-50 border font-mono text-xs select-all break-all">
                          {mfaTotpSecret}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        value={mfaTotpCode}
                        onChange={(e) => setMfaTotpCode(e.target.value)}
                        placeholder="6-digit code"
                        maxLength={6}
                        className="h-8 w-36 font-mono text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={async () => {
                          const res = await security.request('/api/auth/mfa', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ action: 'totp_enable', code: mfaTotpCode }),
                          });
                          const d = await res.json();
                          if (d.ok) {
                            setMfaTotpSecret(null);
                            setMfaTotpUri(null);
                            setMfaTotpCode('');
                            toast({ title: 'Authenticator App Enabled' });
                            loadMfa();
                          } else {
                            toast({ title: sanitizeUserError(d.error, 'Invalid code'), variant: 'destructive' });
                          }
                        }}
                      >
                        Verify &amp; Enable
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {/* Passkeys */}
              <div className="p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-slate-700" />
                    <span className="font-semibold text-xs text-slate-900">Passkeys &amp; Security Keys</span>
                  </div>
                  <span className="text-[11px] font-medium text-slate-600">{mfaPasskeys.length} registered</span>
                </div>
                {mfaPasskeys.length > 0 && (
                  <div className="space-y-1.5">
                    {mfaPasskeys.map((pk) => (
                      <div
                        key={pk.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/70"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-800 truncate">{pk.label || 'Passkey'}</div>
                          {pk.createdAt && (
                            <div className="text-[11px] text-slate-500">
                              Added {new Date(pk.createdAt).toLocaleDateString()}
                            </div>
                          )}
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            const res = await security.request('/api/auth/mfa', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ action: 'passkey_remove', credentialId: pk.id }),
                            });
                            const d = await res.json();
                            if (d.ok) {
                              toast({ title: 'Passkey removed' });
                              loadMfa();
                            } else {
                              toast({ title: sanitizeUserError(d.error, 'Could not remove passkey'), variant: 'destructive' });
                            }
                          }}
                          className="h-7 px-2 text-[11px] text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                        >
                          Remove
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
                {!mfaShowAddPasskey ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setMfaPasskeyLabel('');
                      setMfaShowAddPasskey(true);
                    }}
                  >
                    Register Passkey
                  </Button>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-end gap-2 pt-1">
                    <div className="space-y-1 flex-1 max-w-xs">
                      <Label className="text-xs text-slate-700">Device or passkey name</Label>
                      <Input
                        value={mfaPasskeyLabel}
                        onChange={(e) => setMfaPasskeyLabel(e.target.value)}
                        placeholder="Enter device name"
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setMfaPasskeyLabel('');
                          setMfaShowAddPasskey(false);
                        }}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={async () => {
                          if (typeof window === 'undefined' || !window.PublicKeyCredential) {
                            toast({ title: 'Passkeys are not supported in this browser.', variant: 'destructive' });
                            return;
                          }
                          try {
                            const optRes = await security.request('/api/auth/mfa', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ action: 'passkey_register_options' }),
                            });
                            const opt = await optRes.json();
                            if (!opt.ok) throw new Error(opt.error);
                            const toBuf = (s: string) => {
                              const b = atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
                              const a = new Uint8Array(b.length);
                              for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
                              return a.buffer;
                            };
                            const toB64u = (buf: ArrayBuffer) => {
                              const bytes = new Uint8Array(buf);
                              let str = '';
                              for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
                              return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
                            };
                            const cred = (await navigator.credentials.create({
                              publicKey: {
                                challenge: toBuf(opt.challenge),
                                rp: opt.rp,
                                user: { id: toBuf(opt.user.id), name: opt.user.name, displayName: opt.user.displayName },
                                authenticatorSelection: { userVerification: 'required' },
                                excludeCredentials: (opt.excludeCredentials || []).map(({ id }: { id: string }) => ({ id: toBuf(id), type: 'public-key' as const })),
                                pubKeyCredParams: [{ alg: -7, type: 'public-key' }, { alg: -257, type: 'public-key' }],
                                timeout: 60000,
                              },
                            })) as PublicKeyCredential | null;
                            if (!cred) return;
                            const resp = cred.response as AuthenticatorAttestationResponse;
                            const ver = await security.request('/api/auth/mfa', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                action: 'passkey_register_verify',
                                credentialId: toB64u(cred.rawId),
                                attestationObject: toB64u(resp.attestationObject),
                                clientDataJSON: toB64u(resp.clientDataJSON),
                                label: mfaPasskeyLabel.trim() || 'Passkey',
                              }),
                            });
                            const vd = await ver.json();
                            if (!vd.ok) throw new Error(vd.error);
                            setMfaPasskeyLabel('');
                            setMfaShowAddPasskey(false);
                            toast({ title: 'Passkey registered' });
                            loadMfa();
                          } catch (e: any) {
                            toast({ title: sanitizeUserError(e, 'Passkey registration failed'), variant: 'destructive' });
                          }
                        }}
                      >
                        Continue
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {/* Secondary Email */}
              <div className="p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Mail className="w-4 h-4 text-slate-700" />
                    <span className="font-semibold text-xs text-slate-900">Secondary Recovery Email</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-medium text-slate-600">
                      {mfaSecondaryVerified ? 'Verified' : 'Not verified'}
                    </span>
                    {mfaSecondaryEmail && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          const res = await security.request('/api/auth/mfa', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ action: 'secondary_email_remove' }),
                          });
                          const d = await res.json();
                          if (d.ok) {
                            setMfaSecondaryEmail('');
                            setMfaSecondaryVerified(false);
                            setMfaEmailSent(false);
                            toast({ title: 'Recovery email removed' });
                            loadMfa();
                          } else {
                            toast({ title: sanitizeUserError(d.error, 'Could not remove recovery email'), variant: 'destructive' });
                          }
                        }}
                        className="h-6 px-2 text-[11px] text-rose-600 hover:bg-rose-50"
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    type="email"
                    value={mfaSecondaryEmail}
                    onChange={(e) => setMfaSecondaryEmail(e.target.value)}
                    placeholder="backup@example.com"
                    className="h-8 text-xs max-w-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      const res = await security.request('/api/auth/mfa', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ action: 'secondary_email_send', secondaryEmail: mfaSecondaryEmail }),
                      });
                      const d = await res.json();
                      if (d.ok) {
                        setMfaEmailSent(true);
                        toast({ title: 'Verification code sent' });
                      } else {
                        toast({ title: sanitizeUserError(d.error, 'Could not send code'), variant: 'destructive' });
                      }
                    }}
                  >
                    Send Code
                  </Button>
                </div>
                {mfaEmailSent && (
                  <div className="flex items-center gap-2">
                    <Input
                      value={mfaEmailCode}
                      onChange={(e) => setMfaEmailCode(e.target.value)}
                      placeholder="6-digit code"
                      maxLength={6}
                      className="h-8 w-36 font-mono text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      onClick={async () => {
                        const res = await security.request('/api/auth/mfa', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ action: 'secondary_email_verify', code: mfaEmailCode }),
                        });
                        const d = await res.json();
                        if (d.ok) {
                          setMfaEmailSent(false);
                          setMfaEmailCode('');
                          toast({ title: 'Secondary email verified' });
                          loadMfa();
                        } else {
                          toast({ title: sanitizeUserError(d.error, 'Invalid code'), variant: 'destructive' });
                        }
                      }}
                    >
                      Verify Email
                    </Button>
                  </div>
                )}
              </div>

              {/* Single-Use Backup Codes */}
              <div className="p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-slate-700" />
                    <span className="font-semibold text-xs text-slate-900">Backup Codes</span>
                  </div>
                  <span className="text-[11px] font-medium text-slate-600">
                    {mfaBackupRemaining} unused
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">
                  Save single-use recovery codes in a safe place so you can sign in if you lose access to your authenticator or passkey.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!mfaTotpEnabled && mfaPasskeys.length === 0 && !mfaSecondaryVerified}
                    onClick={async () => {
                      const res = await security.request('/api/auth/mfa', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ action: 'backup_codes_generate' }),
                      });
                      const d = await res.json();
                      if (d.ok && Array.isArray(d.codes)) {
                        setMfaBackupCodes(d.codes);
                        toast({ title: 'New backup codes generated' });
                        loadMfa();
                      } else {
                        toast({ title: sanitizeUserError(d.error, 'Could not generate backup codes'), variant: 'destructive' });
                      }
                    }}
                  >
                    {mfaBackupRemaining > 0 ? 'Regenerate Backup Codes' : 'Generate Backup Codes'}
                  </Button>
                  {mfaBackupCodes && mfaBackupCodes.length > 0 && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          navigator.clipboard?.writeText(mfaBackupCodes.join('\n'));
                          toast({ title: 'Backup codes copied' });
                        }}
                        className="text-xs"
                      >
                        Copy All
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          const blob = new Blob(
                            [`RevletMail Backup Codes (${currentUser?.email || ''})\n\n${mfaBackupCodes.join('\n')}\n`],
                            { type: 'text/plain;charset=utf-8' }
                          );
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = 'revletmail-backup-codes.txt';
                          a.click();
                          URL.revokeObjectURL(url);
                        }}
                        className="text-xs gap-1"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download
                      </Button>
                    </>
                  )}
                </div>
                {mfaBackupCodes && mfaBackupCodes.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2 break-all p-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-800">
                    {mfaBackupCodes.map((code) => (
                      <div key={code} className="px-2 py-1 rounded bg-white border border-slate-200 text-center select-all">
                        {code}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* SIEM Audit Export (for Admin / Security / Compliance roles) */}
              {['ORG_ADMIN', 'SECURITY_ADMIN', 'COMPLIANCE_ADMIN'].includes(currentUser?.role || '') && (
                <div className="p-4 rounded-xl border border-slate-200 flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-xs text-slate-900">Activity log</div>
                    <div className="text-[11px] text-slate-500">Download recent security activity</div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isExportingSiem}
                    onClick={() => void downloadSiemNdjson()}
                  >
                    {isExportingSiem ? (
                      <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5 mr-1.5" />
                    )}
                    {isExportingSiem ? 'Downloading…' : 'Download'}
                  </Button>
                </div>
              )}
                </>
              )}
            </div>
          )}
                {activeTab === 'data-privacy' && (
                  <div className="space-y-2.5">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Policies &amp; Telemetry
                    </h3>
                    <div className="rounded-xl border border-zinc-200/90 bg-white divide-y divide-zinc-200/80">
                      {privacyLinks.map(link => (
                        <a key={link.href} href={link.href}
                          target="_blank" rel="noopener noreferrer"
                          className="flex min-h-14 items-center gap-3 px-5 py-3.5 hover:bg-zinc-50/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-zinc-500">
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium text-zinc-950">{link.label}</span>
                            <span className="mt-0.5 block break-words text-xs text-zinc-500">{link.detail}</span>
                          </span>
                          <ArrowUpRight className="size-4 shrink-0 text-zinc-500" aria-hidden="true" />
                        </a>
                      ))}

                      <div className="flex items-center justify-between gap-4 px-5 py-4">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-zinc-950">Optional Telemetry</p>
                          <p className="mt-0.5 text-xs text-zinc-500">
                            Share anonymized performance and page-view diagnostics (off by default).
                          </p>
                        </div>
                        <Switch
                          checked={telemetryEnabled}
                          onCheckedChange={(checked: boolean) => {
                            setTelemetryEnabled(checked);
                            try {
                              window.localStorage.setItem(
                                'revlet_cookie_preferences_v1',
                                JSON.stringify({ telemetry: checked, updatedAt: new Date().toISOString(), policyVersion: '2026-12-05' })
                              );
                              window.dispatchEvent(new Event('revlet-telemetry-consent-changed'));
                            } catch {
                              // Non-fatal
                            }
                          }}
                          aria-label="Optional Telemetry"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </section>
            </div>
            <footer className="shrink-0 border-t border-zinc-200/80 bg-white px-5 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6 lg:pb-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p role="status" className="min-w-0 text-xs text-zinc-500">
                  {hasUnsavedChanges || imapPopDirty ? 'Unsaved changes' : 'All changes saved'}
                </p>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="outline" onClick={requestClose} disabled={busy} className="h-9 shrink-0 rounded-lg border-zinc-200 bg-white px-4 text-xs font-medium text-zinc-900 hover:bg-zinc-50">
                    {hasUnsavedChanges || imapPopDirty ? 'Cancel' : 'Close'}
                  </Button>
                  {passwordTab ? (
                    <Button type="button" onClick={() => void handleUpdatePassword()} loading={isUpdatingPassword} disabled={busy || !passwordDirty} className="h-9 shrink-0 rounded-lg px-4 text-xs font-medium">
                      {isUpdatingPassword ? 'Updating…' : 'Update password'}
                    </Button>
                  ) : showSave ? (
                    <Button type="button" onClick={handleSaveAll} loading={isSaving} disabled={busy || !canSaveSettings} className="h-9 shrink-0 rounded-lg px-4 text-xs font-medium">
                      {isSaving ? 'Saving…' : 'Save changes'}
                    </Button>
                  ) : null}
                </div>
              </div>
            </footer>
          </div>
        </div>
        {security.dialog}
        <StepUpMfaModal
          isOpen={isStepUpOpen}
          onClose={() => setIsStepUpOpen(false)}
          actionLabel="Verify it’s you to download the activity log."
          onVerified={token => { void downloadSiemNdjson(token); }}
        />
      </DialogContent>
    </Dialog>
  );
}

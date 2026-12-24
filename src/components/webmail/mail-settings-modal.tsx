"use client";

import { useMailDensity } from '@/hooks/use-mail-density';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { McpTokens } from './mcp-tokens';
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useTheme } from '@/components/theme/theme-provider';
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
  Keyboard,
  Palette,
  RemoveFormatting,
  MonitorSmartphone,
  Moon,
  Monitor,
  FolderArchive,
  Upload,
  CheckCircle2,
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

type ConsolidatedSettingsTab =
  | 'general'
  | 'shortcuts'
  | 'appearance'
  | 'accounts'
  | 'filters'
  | 'imap-pop'
  | 'mcp'
  | 'import'
  | 'password'
  | 'signin-security'
  | 'data-privacy';
type LegacySettingsTab = 'experience' | 'identity' | 'mail-flow' | 'clients' | 'security' | 'snippets' | 'app-passwords' | 'password-data';
type SettingsTab = ConsolidatedSettingsTab | LegacySettingsTab;

function normalizeSettingsTab(tab?: string | null): ConsolidatedSettingsTab {
  switch (tab) {
    case 'general':
    case 'experience':
      return 'general';
    case 'shortcuts':
      return 'shortcuts';
    case 'appearance':
      return 'appearance';
    case 'accounts':
    case 'identity':
    case 'snippets':
      return 'accounts';
    case 'filters':
    case 'mail-flow':
      return 'filters';
    case 'imap-pop':
    case 'clients':
    case 'app-passwords':
      return 'imap-pop';
    case 'mcp':
      return 'mcp';
    case 'import':
      return 'import';
    case 'password':
      return 'password';
    case 'signin-security':
    case 'security':
      return 'signin-security';
    case 'data-privacy':
      return 'data-privacy';
    case 'password-data':
      return 'password';
    default:
      return 'general';
  }
}

export function GmailSettingsModal({
  isOpen,
  onClose,
  onOpenRules,
  initialTab,
}: GmailSettingsModalProps) {
  const security = useSecurityRequest();
  const { theme, resolvedTheme, ready: themeReady, setTheme } = useTheme();
  const {
    currentUser,
    sortedJmapIdentities,
    updateIdentityProfile,
    userSettings,
    orgImapPopPolicy,
    updateUserSettings,
  } = useRevletMail();
  const [density, setDensity] = useMailDensity(currentUser?.orgId, currentUser?.userId);
  const { toast } = useToast();

  const [imapPopCollapsed, setImapPopCollapsed] = useState(true);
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

  // Email Import state
  const [importFile, setImportFile] = useState<File | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importResult, setImportResult] = useState<{ imported: number; totalFound: number } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const handleStartImport = async () => {
    if (!importFile) return;
    setIsImporting(true);
    setImportError(null);
    setImportResult(null);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      const res = await fetch('/api/mail/import', { method: 'POST', body: fd });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        setImportError(json.error || 'Import failed.');
      } else {
        setImportResult({ imported: json.imported, totalFound: json.totalFound });
        toast({
          title: 'Import completed',
          description: `Successfully imported ${json.imported} of ${json.totalFound} messages into INBOX.`,
        });
      }
    } catch {
      setImportError('Network error while importing archive.');
    } finally {
      setIsImporting(false);
    }
  };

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

  const [activeTab, setActiveTab] = useState<ConsolidatedSettingsTab>('general');
  const [telemetryEnabled, setTelemetryEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const raw = window.localStorage.getItem('revlet_cookie_preferences_v1');
      if (!raw) return true;
      return JSON.parse(raw)?.telemetry !== false;
    } catch {
      return true;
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
  const [isPasswordConfirmOpen, setIsPasswordConfirmOpen] = useState(false);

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
      const res = await fetch('/api/mail/settings', { cache: 'no-store' });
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
  const imapPopDirty =
    orgImapPopPolicy?.allowUserOverride !== false &&
    (popStatus !== (userSettings?.imapPop?.popStatus ?? 'disabled') ||
      popDeleteBehavior !== (userSettings?.imapPop?.popDeleteBehavior ?? 'keep') ||
      imapEnabled !== (userSettings?.imapPop?.imapEnabled ?? true) ||
      imapAutoExpunge !== (userSettings?.imapPop?.imapAutoExpunge ?? true) ||
      imapExpungeAction !== (userSettings?.imapPop?.imapExpungeAction ?? 'archive') ||
      imapFolderSizeLimit !== (userSettings?.imapPop?.imapFolderSizeLimit ?? 'unlimited'));
  const dirtyByTab: Partial<Record<ConsolidatedSettingsTab, boolean>> = {
    general: generalDirty,
    shortcuts: false,
    appearance: false,
    accounts: identityDirty || snippetDirty,
    filters: filtersDirty,
    'imap-pop': imapPopDirty,
    password: passwordDirty,
  };
  const hasUnsavedChanges = Object.values(dirtyByTab).some(Boolean);

  useEffect(() => {
    if (!isOpen) return;
    let target: ConsolidatedSettingsTab = normalizeSettingsTab(initialTab);
    try {
      const saved = sessionStorage.getItem(settingsTabStorageKey);
      if (!initialTab && saved) target = normalizeSettingsTab(saved);
    } catch {}
    setActiveTab(target);
    setMobileView(target === 'general' ? 'menu' : 'detail');
  }, [isOpen, initialTab, settingsTabStorageKey]);

  const [confirmClose, setConfirmClose] = useState(false);

  const switchTab = (next: SettingsTab) => {
    const normalized = normalizeSettingsTab(next);
    setActiveTab(normalized);
    setMobileView('detail');
    try { sessionStorage.setItem(settingsTabStorageKey, normalized); } catch {}
  };

  const closeSettings = () => {
    setConfirmClose(false);
    setEditingSnippetId(null);
    setSnippetTitle('');
    setSnippetBody('');
    onClose();
  };

  const requestClose = () => {
    if (hasUnsavedChanges) setConfirmClose(true);
    else closeSettings();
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
    if (activeTab === 'accounts' && snippetEditorRef.current) {
      const targetHtml = toSnippetHtml(snippetBody);
      if (snippetEditorRef.current.innerHTML !== targetHtml && document.activeElement !== snippetEditorRef.current) {
        snippetEditorRef.current.innerHTML = targetHtml;
      }
    }
  }, [activeTab, editingSnippetId, snippetBody]);

  useEffect(() => {
    const handleOpenTab = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (isOpen && detail) {
        switchTab(normalizeSettingsTab(detail));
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

    setIsPasswordConfirmOpen(true);
  };

  const confirmUpdatePassword = async () => {
    setIsPasswordConfirmOpen(false);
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
    id: ConsolidatedSettingsTab;
    label: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'general',
      label: 'General',
      description: 'Reading, sending, and notifications',
      icon: Sliders,
    },
    {
      id: 'shortcuts',
      label: 'Shortcuts',
      description: 'Keyboard navigation and quick action keys',
      icon: Keyboard,
    },
    {
      id: 'appearance',
      label: 'Appearance',
      description: 'Theme and device display options',
      icon: Palette,
    },
    {
      id: 'accounts',
      label: 'Accounts',
      description: 'Sending addresses, signatures, and templates',
      icon: User,
    },
    {
      id: 'filters',
      label: 'Blocking & Filters',
      description: 'Filter rules and blocked sender addresses',
      icon: Shield,
    },
    {
      id: 'imap-pop',
      label: 'Mail Clients',
      description: 'IMAP, POP3, and device app passwords',
      icon: MonitorSmartphone,
    },
    {
      id: 'mcp',
      label: 'API & MCP',
      description: 'AI assistant bridges and personal access tokens',
      icon: Link2,
    },
    {
      id: 'import',
      label: 'Email Import',
      description: 'Import .eml and .mbox files into your inbox',
      icon: FolderArchive,
    },
    {
      id: 'password',
      label: 'Password',
      description: 'Update your account login password',
      icon: Lock,
    },
    {
      id: 'signin-security',
      label: 'Sign-In Security',
      description: 'Two-step verification, passkeys, and recovery',
      icon: Shield,
    },
    {
      id: 'data-privacy',
      label: 'Data & Privacy',
      description: 'Platform policies, diagnostics, and telemetry',
      icon: FileText,
    },
  ];

  const activeSectionMeta = settingsSections.find(section => section.id === activeTab) ?? settingsSections[0];
  const canSaveSettings = generalDirty || identityDirty || filtersDirty || imapPopDirty;
  const showSave = canSaveSettings || activeTab === 'general' || activeTab === 'accounts' || activeTab === 'filters' || activeTab === 'imap-pop';
  const passwordTab = activeTab === 'password' && passwordDirty;
  const busy = isSaving || isUpdatingPassword;
  const privacyLinks = [
    { label: 'Privacy Policy', detail: 'How RevletMail collects and processes data', href: 'https://revlet.me/privacy/' },
    { label: 'Terms of Service', detail: 'Service terms for using RevletMail', href: 'https://revlet.me/terms/' },
    { label: 'Cookie Policy', detail: 'Essential storage and optional telemetry', href: 'https://revlet.me/cookies/' },
    { label: 'Security Whitepaper', detail: 'Cryptographic architecture, JMAP isolation, and compliance controls', href: 'https://revlet.me/security-whitepaper/' },
  ];

  useEffect(() => {
    if (panelRef.current) panelRef.current.scrollTop = 0;
  }, [activeTab, isOpen]);

  return (
    <Dialog open={isOpen} onOpenChange={open => { if (!open) requestClose(); }}>
      <DialogContent
        aria-describedby={undefined}
        className="inset-0 flex h-[100dvh] max-h-none w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 bg-card p-0 pt-[env(safe-area-inset-top)] text-foreground shadow-none motion-reduce:animate-none sm:rounded-none lg:inset-auto lg:left-1/2 lg:top-1/2 lg:h-[min(840px,calc(100dvh-64px))] lg:max-h-[calc(100dvh-64px)] lg:w-[calc(100vw-64px)] lg:max-w-[1200px] lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-panel lg:border lg:border-border lg:pt-0 lg:shadow-2xl [&>button]:hidden"
      >
        <header className="flex min-h-16 shrink-0 items-center justify-between gap-3 border-b border-border px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {mobileView === 'detail' && (
              <Button type="button" size="icon" variant="ghost" aria-label="Back to settings sections"
                className="-ml-2 shrink-0 lg:hidden"
                onClick={() => setMobileView('menu')}>
                <ChevronLeft aria-hidden="true" />
              </Button>
            )}
            <div className="min-w-0">
              <DialogTitle className="text-lg font-semibold tracking-tight text-foreground">Settings</DialogTitle>
              {mobileView === 'detail' && (
                <nav aria-label="Current settings location" className="truncate text-xs text-muted-foreground lg:hidden">
                  <span aria-current="page">{activeSectionMeta.label}</span>
                </nav>
              )}
            </div>
          </div>
          <Button type="button" size="icon" variant="ghost" aria-label="Close settings" className="shrink-0" onClick={requestClose}>
            <X aria-hidden="true" />
          </Button>
        </header>

        <Tabs value={activeTab} onValueChange={(next) => switchTab(next as SettingsTab)} activationMode="manual" className="flex min-h-0 flex-1 flex-row overflow-hidden">
          {/* Desktop Left Sidebar Navigation */}
          <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-border bg-card/60 p-4 space-y-1 overflow-y-auto">
            {settingsSections.map(({ id, label, description, icon: Icon }) => {
              const isActive = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => switchTab(id)}
                  className={cn(
                    'group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-xs font-medium transition-colors',
                    isActive
                      ? 'bg-primary text-primary-foreground shadow-xs'
                      : 'text-foreground hover:bg-muted text-muted-foreground hover:text-foreground'
                  )}
                >
                  <Icon className={cn('size-4 shrink-0', isActive ? 'text-primary-foreground' : 'text-muted-foreground group-hover:text-foreground')} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  {dirtyByTab[id] && (
                    <span className={cn('size-2 shrink-0 rounded-full', isActive ? 'bg-primary-foreground' : 'bg-primary')}>
                      <span className="sr-only">Unsaved changes</span>
                    </span>
                  )}
                </button>
              );
            })}
          </aside>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* Mobile menu list */}
          <nav aria-label="Settings sections mobile" className={cn(
            'min-h-0 w-full shrink-0 overflow-y-auto overscroll-contain bg-background px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 lg:hidden',
            mobileView === 'detail' && 'hidden',
          )}>
            <div className="divide-y divide-border overflow-hidden rounded-panel border border-border bg-card">
              {settingsSections.map(section => (
                <button key={section.id} type="button" aria-current={activeTab === section.id ? 'true' : undefined}
                  onClick={() => switchTab(section.id)}
                  className="group flex min-h-14 w-full items-center gap-3 aria-[current=true]:bg-muted px-4 py-3 text-left text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                  <section.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium leading-snug">{section.label}</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{section.description}</span>
                  </span>
                  {dirtyByTab[section.id] && (
                    <span className="size-2 shrink-0 rounded-full bg-primary"><span className="sr-only">Unsaved changes</span></span>
                  )}
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </button>
              ))}
            </div>
          </nav>

          <TabsContent value={activeTab} className={cn('mt-0 min-h-0 min-w-0 flex-1 flex-col bg-background', mobileView === 'menu' ? 'hidden lg:flex' : 'flex')}>
            {dirtyByTab[activeTab] && (
              <p role="status" className="border-b border-border bg-status-pending-surface px-4 py-2 text-sm text-status-pending sm:px-6">
                Unsaved changes in {activeSectionMeta.label}
              </p>
            )}
            <div ref={panelRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-background">
              <section aria-label={activeSectionMeta.label} className="w-full space-y-6 px-4 py-5 text-sm text-foreground sm:px-6">

          {activeTab === 'mcp' && <McpTokens />}

          {/* 1. GENERAL TAB */}
          {activeTab === 'general' && (
            <div className="space-y-6">
              <Card className="bg-card border border-border shadow-none rounded-panel overflow-hidden">
                <CardHeader className="p-6 pb-4">
                  <CardTitle className="font-semibold text-foreground">
                    Reading &amp; Sending
                  </CardTitle>
                  <CardDescription className="text-muted-foreground">
                    Configure mailbox density, undo send delay, and notifications.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-6 pt-0">
                  <div className="divide-y divide-border max-w-none">
                    <div className="flex flex-col justify-between gap-2 py-4 sm:flex-row sm:items-center">
                      <div className="space-y-1">
                        <Label htmlFor="mail-density">Message List Density</Label>
                        <p className="text-xs text-muted-foreground">Applies immediately on this device.</p>
                      </div>
                      <select id="mail-density" value={density} className="h-control rounded-control border border-input bg-card px-2"
                        onChange={event => {
                          const { value } = event.target;
                          if (value === 'compact' || value === 'standard' || value === 'comfortable') setDensity(value);
                        }}>
                        <option value="compact">Compact</option>
                        <option value="standard">Standard</option>
                        <option value="comfortable">Comfortable</option>
                      </select>
                    </div>

                    {/* Maximum conversations per page */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-4">
                      <div className="space-y-0.5">
                        <Label htmlFor="mail-page-size" className="text-sm font-medium text-foreground">
                          Maximum Conversations Per Page
                        </Label>
                        <p id="mail-page-size-help" className="text-xs text-muted-foreground max-w-md leading-relaxed">
                          Sets the list limit per page.
                        </p>
                      </div>
                      <div className="relative inline-flex items-center shrink-0">
                        <select
                          id="mail-page-size"
                          aria-describedby="mail-page-size-help"
                          value={pageSize}
                          onChange={(e) => setPageSize(normalizeMailPageSize(Number(e.target.value)))}
                          className="h-control min-w-[116px] pl-3 pr-9 appearance-none rounded-lg border border-border bg-card text-xs font-medium text-foreground focus:outline-none focus:border-ring cursor-pointer"
                        >
                          {MAIL_PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
                        </select>
                        <ChevronDown className="w-3.5 h-3.5 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>

                    {/* Conversation view + inset Show newest messages on top */}
                    <div className="py-4 space-y-3">
                      <div className="flex items-center justify-between gap-4">
                        <div className="space-y-0.5">
                          <div className="text-sm font-medium text-foreground">Conversation View</div>
                          <p className="text-xs text-muted-foreground">
                            Group related replies together into single threads in your inbox.
                          </p>
                        </div>
                        <Switch
                          checked={conversationView}
                          onCheckedChange={(checked: boolean) => setConversationView(checked)}
                          aria-label="Conversation View"
                        />
                      </div>

                      <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-muted px-4 py-3">
                        <div className="space-y-0.5">
                          <div className="text-xs font-medium text-foreground">Show Newest Messages On Top</div>
                          <p className="text-xs text-muted-foreground">
                            Order replies from newest to oldest inside open threads.
                          </p>
                        </div>
                        <Switch
                          checked={newestOnTop}
                          disabled={!conversationView}
                          onCheckedChange={(checked: boolean) => setNewestOnTop(checked)}
                          aria-label="Show Newest Messages On Top"
                        />
                      </div>
                    </div>

                    {/* Desktop notifications */}
                    <div className="flex items-center justify-between gap-4 py-4">
                      <div className="space-y-0.5">
                        <div className="text-sm font-medium text-foreground">Desktop Notifications</div>
                        <p className="text-xs text-muted-foreground">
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
                        aria-label="Desktop Notifications"
                      />
                    </div>

                    {/* Undo Send */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-4">
                      <div className="space-y-0.5">
                        <div className="text-sm font-medium text-foreground">Undo Send</div>
                        <p className="text-xs text-muted-foreground">
                          Cancellation window available immediately after clicking send.
                        </p>
                      </div>
                      <div className="relative inline-flex items-center shrink-0">
                        <select
                          aria-label="Undo Send Window"
                          value={undoSendSeconds}
                          onChange={(e) => setUndoSendSeconds(e.target.value)}
                          className="h-control min-w-[128px] pl-3 pr-9 appearance-none rounded-lg border border-border bg-card text-xs font-medium text-foreground focus:outline-none focus:border-ring cursor-pointer"
                        >
                          <option value="5">5 seconds</option>
                          <option value="10">10 seconds</option>
                          <option value="20">20 seconds</option>
                          <option value="30">30 seconds</option>
                        </select>
                        <ChevronDown className="w-3.5 h-3.5 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>

                    {/* Default reply behavior */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-4">
                      <div className="space-y-0.5">
                        <div className="text-sm font-medium text-foreground">Default Reply Behavior</div>
                        <p className="text-xs text-muted-foreground">
                          Choose whether replying defaults to the sender or all recipients.
                        </p>
                      </div>
                      <div className="inline-flex shrink-0 items-center rounded-lg border border-border bg-muted p-0.5">
                        <button
                          type="button"
                          onClick={() => setDefaultReplyBehavior('reply')}
                          className={cn(
                            'rounded-md px-3 py-2 text-xs font-medium transition-colors',
                            defaultReplyBehavior === 'reply'
                              ? 'bg-card text-foreground shadow-2xs'
                              : 'text-muted-foreground hover:text-foreground'
                          )}
                        >
                          Reply
                        </button>
                        <button
                          type="button"
                          onClick={() => setDefaultReplyBehavior('reply_all')}
                          className={cn(
                            'rounded-md px-3 py-2 text-xs font-medium transition-colors',
                            defaultReplyBehavior === 'reply_all'
                              ? 'bg-card text-foreground shadow-2xs'
                              : 'text-muted-foreground hover:text-foreground'
                          )}
                        >
                          Reply All
                        </button>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* 2. SHORTCUTS TAB */}
          {activeTab === 'shortcuts' && (
            <div className="space-y-6">
              <Card className="bg-card border border-border shadow-none rounded-panel overflow-hidden">
                <CardHeader className="p-6 pb-4">
                  <CardTitle className="font-semibold text-foreground flex items-center justify-between">
                    <span>Keyboard Shortcuts</span>
                    <Switch
                      checked={keyboardShortcuts}
                      onCheckedChange={(checked: boolean) => {
                        setKeyboardShortcuts(checked);
                        void updateUserSettings({ keyboardShortcuts: checked });
                      }}
                      aria-label="Enable Keyboard Shortcuts"
                    />
                  </CardTitle>
                  <CardDescription className="text-muted-foreground">
                    Navigate threads, draft replies, and organize your inbox quickly with single keys.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-6 pt-0 space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div className="space-y-2 text-left">
                      <h4 className="text-xs font-semibold text-foreground px-1">Thread Navigation</h4>
                      <div className="rounded-panel border border-border divide-y divide-border bg-card overflow-hidden">
                        {[
                          { key: 'j', desc: 'Next thread' },
                          { key: 'k', desc: 'Previous thread' },
                          { key: 'x', desc: 'Select or deselect thread' },
                          { key: 'u', desc: 'Return to thread list' },
                        ].map((item) => (
                          <div key={item.key} className="flex items-center justify-between gap-2 p-2.5 text-xs">
                            <span className="text-muted-foreground font-medium">{item.desc}</span>
                            <kbd className="px-2 py-0.5 text-xs font-mono font-semibold bg-muted text-foreground border border-border rounded shrink-0">{item.key}</kbd>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2 text-left">
                      <h4 className="text-xs font-semibold text-foreground px-1">Email Actions</h4>
                      <div className="rounded-panel border border-border divide-y divide-border bg-card overflow-hidden">
                        {[
                          { key: 'e', desc: 'Archive thread' },
                          { key: '#', desc: 'Delete thread' },
                          { key: 's', desc: 'Star thread' },
                          { key: 'r', desc: 'Reply to conversation' },
                        ].map((item) => (
                          <div key={item.key} className="flex items-center justify-between gap-2 p-2.5 text-xs">
                            <span className="text-muted-foreground font-medium">{item.desc}</span>
                            <kbd className="px-2 py-0.5 text-xs font-mono font-semibold bg-muted text-foreground border border-border rounded shrink-0">{item.key}</kbd>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2 text-left">
                      <h4 className="text-xs font-semibold text-foreground px-1">Search &amp; Tools</h4>
                      <div className="rounded-panel border border-border divide-y divide-border bg-card overflow-hidden">
                        {[
                          { key: '/', desc: 'Focus search bar' },
                          { key: '⌘ / Ctrl + K', desc: 'Command palette' },
                          { key: '?', desc: 'Shortcuts guide' },
                        ].map((item) => (
                          <div key={item.key} className="flex items-center justify-between gap-2 p-2.5 text-xs">
                            <span className="text-muted-foreground font-medium">{item.desc}</span>
                            <kbd className="px-2 py-0.5 text-xs font-mono font-semibold bg-muted text-foreground border border-border rounded shrink-0">{item.key}</kbd>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* 3. APPEARANCE TAB */}
          {activeTab === 'appearance' && (
            <div className="space-y-6">
              <Card className="bg-card border border-border shadow-none rounded-panel overflow-hidden">
                <CardHeader className="p-6 pb-4">
                  <CardTitle className="font-semibold text-foreground">
                    Appearance
                  </CardTitle>
                  <CardDescription className="text-muted-foreground">
                    Choose how RevletMail looks on this device.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-6 pt-0">
                  <div className="w-full divide-y divide-border rounded-lg border border-border bg-background">
                    <div className="flex min-h-16 items-center gap-3 p-3 sm:px-4">
                      <Moon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <div className="min-w-0 flex-1 text-left">
                        <Label htmlFor="mail-settings-dark-mode" className="text-sm font-medium text-foreground">Dark Mode</Label>
                        <p id="mail-settings-dark-mode-description" className="text-xs text-muted-foreground">
                          {themeReady && theme === 'system' ? 'Follows your device appearance.' : 'Use a dark appearance in RevletMail.'}
                        </p>
                      </div>
                      <Switch
                        id="mail-settings-dark-mode"
                        aria-describedby="mail-settings-dark-mode-description"
                        checked={resolvedTheme === 'dark'}
                        disabled={!themeReady}
                        onCheckedChange={(checked) => setTheme(checked ? 'dark' : 'light')}
                      />
                    </div>
                    <div className="flex min-h-16 items-center gap-3 p-3 sm:px-4">
                      <Monitor className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <Label htmlFor="mail-settings-system-theme" className="min-w-0 flex-1 text-left text-sm font-medium text-foreground">Follow System</Label>
                      <Switch
                        id="mail-settings-system-theme"
                        checked={theme === 'system'}
                        disabled={!themeReady}
                        onCheckedChange={(checked) => setTheme(checked ? 'system' : resolvedTheme)}
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* 2. ACCOUNTS TAB (Accounts & Signatures + Snippets stacked) */}
          {activeTab === 'accounts' && (
            <div className="min-w-0 space-y-6">
              <Card className="bg-card border border-border shadow-none rounded-panel overflow-hidden">
                <CardHeader className="p-6 pb-4">
                  <CardTitle className="font-semibold text-foreground">Send Mail As &amp; Signatures</CardTitle>
                  <CardDescription className="text-muted-foreground">
                    Select which address to configure display name and signature for.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-6 pt-0 space-y-4">
                  <div className="space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="relative inline-flex items-center w-full">
                        <select
                          value={selectedIdentityId}
                          onChange={(e) => handleIdentityChange(e.target.value)}
                          className="h-control w-full pl-3 pr-9 appearance-none rounded-control border border-input bg-background text-xs font-semibold text-foreground focus:outline-none focus:border-primary cursor-pointer truncate"
                        >
                          {sortedJmapIdentities.map((id) => (
                            <option key={id.id} value={id.id}>
                              {id.email} {id.isPrimary ? '(Default)' : ''}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-muted-foreground absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>

                {/* Display Name */}
                <div className="space-y-1.5 pt-2">
                  <Label className="text-xs font-semibold text-foreground">
                    Sender Display Name:
                  </Label>
                  <Input
                    type="text"
                    value={signatureName}
                    onChange={(e) => setSignatureName(e.target.value)}
                    placeholder="e.g. John Doe"
                    className="h-10 bg-card"
                  />
                </div>

                {/* Signature Editor */}
                <div className="space-y-1.5 pt-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold text-foreground">
                      Email Signature:
                    </Label>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">
                        Automatically appended to outgoing emails (supports HTML)
                      </span>
                      {signatureHtml && (
                        <button
                          type="button"
                          onClick={() => setSignatureHtml('')}
                          className="text-xs font-medium text-destructive hover:underline"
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
                    className="text-xs font-mono bg-card resize-y"
                  />
                  {signatureHtml.trim() && (
                    <div className="mt-2 rounded-lg border border-border bg-card p-3 space-y-1">
                      <div className="text-xs font-semibold  text-muted-foreground">
                        Signature Preview
                      </div>
                      <div
                        className="text-xs text-foreground/90 prose prose-sm max-w-none"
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
                </CardContent>
              </Card>

              <Card className="bg-card border border-border shadow-none rounded-panel overflow-hidden">
                <CardHeader className="p-6 pb-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <CardTitle className="font-semibold text-foreground">Custom Snippets &amp; Templates</CardTitle>
                      <CardDescription className="text-muted-foreground">
                        Create reusable response snippets with dynamic variables.
                      </CardDescription>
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
                          if (snippetEditorRef.current) snippetEditorRef.current.innerHTML = '';
                        }}
                    className="h-7 text-xs bg-card text-muted-foreground"
                  >
                    + New Snippet
                  </Button>
                )}
              </div>
                </CardHeader>
                <CardContent className="p-6 pt-0 space-y-4">

              {/* Snippet Editor Card */}
              <div className="p-4 bg-muted rounded-xl border border-border space-y-3.5">
                <div className="font-semibold text-foreground text-xs flex items-center gap-2">
                  <FileText className="w-3.5 h-3.5 text-muted-foreground" />
                  <span>{editingSnippetId ? 'Edit Snippet' : 'Create New Snippet'}</span>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground/90">Snippet Title</Label>
                  <Input
                    value={snippetTitle}
                    onChange={(e) => setSnippetTitle(e.target.value)}
                    placeholder="e.g. Follow-up on Inquiry"
                    className="h-10 bg-card"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label className="text-xs font-semibold text-foreground/90">Template Content (Rich HTML)</Label>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <span>Click to insert:</span>
                      <button
                        type="button"
                        onClick={() => insertSnippetVariable('{{first_name}}')}
                        className="px-1.5 py-0.5 rounded bg-muted text-foreground/90 hover:bg-secondary font-mono text-xs border border-border cursor-pointer"
                      >
                        {"{{first_name}}"}
                      </button>
                      <button
                        type="button"
                        onClick={() => insertSnippetVariable('{{my_name}}')}
                        className="px-1.5 py-0.5 rounded bg-muted text-foreground/90 hover:bg-secondary font-mono text-xs border border-border cursor-pointer"
                      >
                        {"{{my_name}}"}
                      </button>
                      <button
                        type="button"
                        onClick={() => insertSnippetVariable('{{date}}')}
                        className="px-1.5 py-0.5 rounded bg-muted text-foreground/90 hover:bg-secondary font-mono text-xs border border-border cursor-pointer"
                      >
                        {"{{date}}"}
                      </button>
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-card overflow-hidden focus-within:ring-2 focus-within:ring-ring/10 focus-within:border-ring">
                    <div className="flex items-center gap-0.5 px-2 py-1 border-b border-border bg-muted">
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          execSnippetFormat('bold');
                        }}
                        className="p-1.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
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
                        className="p-1.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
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
                        className="p-1.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                        title="Underline"
                        aria-label="Underline"
                      >
                        <Underline className="w-3.5 h-3.5" />
                      </button>
                      <div className="w-px h-3.5 bg-secondary mx-1" />
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          execSnippetFormat('insertUnorderedList');
                        }}
                        className="p-1.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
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
                        className="p-1.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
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
                        className="p-1.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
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
                        className="p-1.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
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
                      className="min-h-[120px] max-h-56 overflow-y-auto px-3 py-2 text-xs text-foreground leading-relaxed outline-none prose prose-sm max-w-none [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:text-status-info [&_a]:underline empty:before:content-[attr(data-placeholder)] empty:before:text-muted-foreground"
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
                      className="h-7 text-xs text-muted-foreground"
                    >
                      Cancel
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSaveSnippet}
                    className="h-7 px-4 text-xs bg-primary hover:bg-primary/90 text-primary-foreground font-medium rounded-lg"
                  >
                    {editingSnippetId ? 'Update Snippet' : 'Save Snippet'}
                  </Button>
                </div>
              </div>

              {/* Saved Snippets List */}
              <div className="space-y-2.5 pt-5">
                <div className="font-semibold text-foreground text-xs">
                  Your Saved Snippets ({snippets.length})
                </div>
                {snippets.length === 0 ? (
                  <div className="p-6 text-center rounded-xl border border-dashed border-border text-muted-foreground text-xs">
                    No custom snippets yet. Create one above to speed up email drafting.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2">
                    {snippets.map((snip) => (
                      <div
                        key={snip.id}
                        className="p-3 bg-card border border-border rounded-xl flex items-start justify-between gap-3 shadow-2xs hover:border-input transition-colors"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="font-semibold text-foreground text-xs flex items-center gap-2">
                            <FileText className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                            <span className="truncate">{snip.title}</span>
                          </div>
                          <div
                            className="text-xs text-muted-foreground line-clamp-3 leading-relaxed [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-decimal [&_ol]:pl-4 [&_a]:text-status-info [&_a]:underline"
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
                            className="h-7 w-7 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg"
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
                            className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-status-error-surface rounded-lg"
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
                </CardContent>
              </Card>
            </div>
          )}

          {/* 6. PASSWORD TAB */}
          {activeTab === 'password' && (
            <div className="min-w-0 space-y-6">
              <Card className="bg-card border border-border shadow-none rounded-panel overflow-hidden">
                <CardHeader className="p-6 pb-4">
                  <CardTitle className="font-semibold text-foreground">Change Mailbox Password</CardTitle>
                  <CardDescription className="text-muted-foreground">
                    Update the password you use to sign in to RevletMail. Minimum 8 characters.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-6 pt-0 space-y-4">

              {passwordError && (
                <div className="p-3 rounded-lg bg-status-error-surface border border-destructive/30 flex items-start gap-2 text-xs text-destructive animate-in fade-in">
                  <AlertCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
                  <div className="leading-relaxed flex-1">{passwordError}</div>
                </div>
              )}

              {passwordSuccess && (
                <div className="p-3 rounded-lg bg-status-success/10 border border-status-success/30 flex items-start gap-2 text-xs text-status-success animate-in fade-in">
                  <Check className="w-4 h-4 text-status-success shrink-0 mt-0.5" />
                  <div className="leading-relaxed flex-1">{passwordSuccess}</div>
                </div>
              )}

              <form onSubmit={handleUpdatePassword} className="space-y-4 pt-1">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">Current Password</Label>
                  <div className="relative">
                    <Input
                      type={showCurrentPass ? 'text' : 'password'}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter current password"
                      className="h-10 bg-card pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPass(!showCurrentPass)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground/90"
                    >
                      {showCurrentPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">New Password</Label>
                  <div className="relative">
                    <Input
                      type={showNewPass ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="h-10 bg-card pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPass(!showNewPass)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground/90"
                    >
                      {showNewPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <div className="pt-1 space-y-1 text-xs">
                    <div className={cn('flex items-center gap-2', newPassword.length >= 8 && newPassword.length <= 128 ? 'text-status-success' : 'text-muted-foreground')}>
                      <Check className="w-3 h-3" />
                      <span>8–128 characters</span>
                    </div>
                    <div className={cn('flex items-center gap-2', /[A-Za-z]/.test(newPassword) && /[\d\W_]/.test(newPassword) ? 'text-status-success' : 'text-muted-foreground')}>
                      <Check className="w-3 h-3" />
                      <span>At least one letter and one number or symbol</span>
                    </div>
                    {newPassword.length > 0 && currentPassword.length > 0 && newPassword === currentPassword && (
                      <div className="text-destructive">Must be different from your current password</div>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">Confirm New Password</Label>
                  <div className="relative">
                    <Input
                      type={showConfirmPass ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      className="h-10 bg-card pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPass(!showConfirmPass)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground/90"
                    >
                      {showConfirmPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

              </form>
                </CardContent>
              </Card>
            </div>
          )}

          {/* 7. SIGN-IN SECURITY TAB */}
          {activeTab === 'signin-security' && (
            <div className="min-w-0 space-y-6">
            <Card className="bg-card border border-border shadow-none rounded-panel overflow-hidden">
              <CardHeader className="p-6 pb-4">
                <CardTitle className="font-semibold text-foreground">Sign-In &amp; Two-Step Verification</CardTitle>
                <CardDescription className="text-muted-foreground">
                  Manage passkeys, authenticator codes, backup codes, and account activity.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-6 pt-0 space-y-5">
              {mfaLoading ? (
                <div className="space-y-4">
                  {Array.from({ length: 3 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="p-4 rounded-xl border border-border flex items-center justify-between gap-4 animate-pulse"
                    >
                      <div className="space-y-2 flex-1">
                        <div className="h-4 w-40 rounded bg-secondary" />
                        <div className="h-3 w-64 rounded bg-muted" />
                      </div>
                      <div className="h-8 w-24 rounded-lg bg-secondary shrink-0" />
                    </div>
                  ))}
                </div>
              ) : (
                <>
              {/* 2-Step Verification Overview Banner */}
              <div className="p-4 rounded-xl border border-border bg-muted flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-foreground" />
                    <span className="font-semibold text-xs text-foreground">2-Step Verification</span>
                    <span
                      className={cn(
                        'px-2 py-0.5 rounded-full text-xs font-semibold',
                        mfaTotpEnabled || mfaPasskeys.length > 0 || mfaSecondaryVerified
                          ? 'bg-status-success/10 text-status-success'
                          : 'bg-secondary text-foreground/90'
                      )}
                    >
                      {mfaTotpEnabled || mfaPasskeys.length > 0 || mfaSecondaryVerified ? 'On' : 'Off'}
                    </span>
                    {mfaEnforced && (
                      <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-status-pending-surface text-status-pending">
                        Required by Organization
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Protect your RevletMail account with an authenticator app, passkeys, recovery email, and single-use backup codes.
                  </p>
                </div>
                <div className="text-xs font-medium text-muted-foreground">
                  {[mfaTotpEnabled, mfaPasskeys.length > 0, mfaSecondaryVerified].filter(Boolean).length} active method(s)
                </div>
              </div>

              {/* Authenticator App */}
              <div className="p-4 rounded-xl border border-border space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-foreground/90" />
                    <span className="font-semibold text-xs text-foreground">Authenticator App</span>
                  </div>
                  <span
                    className={cn(
                      'text-xs font-medium px-2 py-0.5 rounded-full',
                      mfaTotpEnabled ? 'bg-status-success/10 text-status-success' : 'text-muted-foreground'
                    )}
                  >
                    {mfaTotpEnabled ? 'Enrolled' : 'Not enrolled'}
                  </span>
                </div>
                {mfaTotpEnabled && !mfaTotpDisableMode && (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-xs text-muted-foreground">
                      6-digit time-based verification codes are active.
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setMfaTotpDisableMode(true);
                      }}
                      className="h-7 px-2 text-xs text-destructive border-destructive/30 hover:bg-status-error-surface"
                    >
                      Disable Authenticator
                    </Button>
                  </div>
                )}
                {mfaTotpEnabled && mfaTotpDisableMode && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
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
                  <div className="space-y-3 pt-3 border-t border-border">
                    <p className="text-xs text-muted-foreground">
                      Scan this QR code with your authenticator app, or enter the key manually:
                    </p>
                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                      {mfaTotpQr && (
                        <div className="p-2 rounded-lg bg-card border border-border shrink-0">
                          <img src={mfaTotpQr} alt="Authenticator QR Code" className="w-36 h-36" />
                        </div>
                      )}
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="text-xs font-medium text-muted-foreground">Setup Key</div>
                        <div className="p-2 rounded bg-muted border font-mono text-xs select-all break-all">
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
              <div className="p-4 rounded-xl border border-border space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-foreground/90" />
                    <span className="font-semibold text-xs text-foreground">Passkeys &amp; Security Keys</span>
                  </div>
                  <span className="text-xs font-medium text-muted-foreground">{mfaPasskeys.length} registered</span>
                </div>
                {mfaPasskeys.length > 0 && (
                  <div className="space-y-1.5">
                    {mfaPasskeys.map((pk) => (
                      <div
                        key={pk.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-muted border border-border"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-foreground truncate">{pk.label || 'Passkey'}</div>
                          {pk.createdAt && (
                            <div className="text-xs text-muted-foreground">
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
                          className="h-7 px-2 text-xs text-destructive hover:bg-status-error-surface hover:text-destructive"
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
                      <Label className="text-xs text-foreground/90">Device or passkey name</Label>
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
              <div className="p-4 rounded-xl border border-border space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Mail className="w-4 h-4 text-foreground/90" />
                    <span className="font-semibold text-xs text-foreground">Secondary Recovery Email</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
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
                        className="h-6 px-2 text-xs text-destructive hover:bg-status-error-surface"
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
              <div className="p-4 rounded-xl border border-border space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-foreground/90" />
                    <span className="font-semibold text-xs text-foreground">Backup Codes</span>
                  </div>
                  <span className="text-xs font-medium text-muted-foreground">
                    {mfaBackupRemaining} unused
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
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
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2 break-all p-3 rounded-lg bg-muted border border-border font-mono text-xs text-foreground">
                    {mfaBackupCodes.map((code) => (
                      <div key={code} className="px-2 py-1 rounded bg-card border border-border text-center select-all">
                        {code}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* SIEM Audit Export (for Admin / Security / Compliance roles) */}
              {['ORG_ADMIN', 'SECURITY_ADMIN', 'COMPLIANCE_ADMIN'].includes(currentUser?.role || '') && (
                <div className="p-4 rounded-xl border border-border flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-xs text-foreground">Activity Log</div>
                    <div className="text-xs text-muted-foreground">Download recent security activity</div>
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
              </CardContent>
            </Card>
            </div>
          )}

          {/* 8. DATA & PRIVACY TAB */}
          {activeTab === 'data-privacy' && (
            <div className="min-w-0 space-y-6">
              <Card className="bg-card border border-border shadow-none rounded-panel overflow-hidden">
                <CardHeader className="p-6 pb-4">
                  <CardTitle className="font-semibold text-foreground">
                    Data &amp; Privacy
                  </CardTitle>
                  <CardDescription className="text-muted-foreground">
                    Review our platform policies or manage optional diagnostics and telemetry preferences.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-6 pt-0 space-y-4">
                  <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-muted/50 p-4">
                    <div className="space-y-0.5 text-left">
                      <Label htmlFor="mail-allow-telemetry-switch" className="text-xs font-semibold text-foreground cursor-pointer">
                        Allow Telemetry Services
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Share anonymized performance and page-view diagnostics (enabled by default; toggle off anytime).
                      </p>
                    </div>
                    <Switch
                      id="mail-allow-telemetry-switch"
                      checked={telemetryEnabled}
                      onCheckedChange={(checked: boolean) => {
                        setTelemetryEnabled(checked);
                        try {
                          window.localStorage.setItem(
                            'revlet_cookie_preferences_v1',
                            JSON.stringify({ telemetry: checked, updatedAt: new Date().toISOString(), policyVersion: '2026-11-24' })
                          );
                          window.dispatchEvent(new Event('revlet-telemetry-consent-changed'));
                        } catch {
                          // Non-fatal
                        }
                      }}
                      aria-label="Allow Telemetry Services"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {privacyLinks.map(link => (
                      <a key={link.href} href={link.href}
                        target="_blank" rel="noopener noreferrer"
                        className="flex items-center justify-between gap-3 rounded-lg border border-border px-4 py-3 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-foreground">{link.label}</p>
                          <p className="text-xs text-muted-foreground truncate">{link.detail}</p>
                        </div>
                        <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </a>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* 3. BLOCKING & FILTERS TAB */}
          {activeTab === 'filters' && (
            <div className="min-w-0 space-y-6">
              <Card className="bg-card border border-border shadow-none rounded-panel overflow-hidden">
                <CardHeader className="p-6 pb-4">
                  <CardTitle className="font-semibold text-foreground">Blocked Addresses</CardTitle>
                  <CardDescription className="text-muted-foreground">
                    New messages from these addresses go to Spam.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-6 pt-0 space-y-4">
                  <div className="space-y-4">

                <form onSubmit={handleAddBlockedSender} className="flex gap-2">
                  <Input
                    type="email"
                    value={newBlockedSender}
                    onChange={(e) => setNewBlockedSender(e.target.value)}
                    placeholder="Enter email to block (e.g. spammer@example.com)..."
                    className="h-10 min-w-0 flex-1 bg-card"
                  />
                  <Button type="submit" size="sm" className="h-10 shrink-0 px-3 gap-2 bg-primary hover:bg-primary/90 text-primary-foreground">
                    <Plus className="w-3.5 h-3.5" />
                    Block
                  </Button>
                </form>

                <div className="rounded-xl border border-border divide-y divide-border bg-card overflow-hidden shadow-2xs">
                  {blockedSenders.length === 0 ? (
                    <div className="p-4 text-center text-muted-foreground text-xs">
                      No blocked senders. You can block senders above.
                    </div>
                  ) : (
                    blockedSenders.map((email) => (
                      <div
                        key={email}
                        className="flex items-center justify-between p-2.5 text-xs hover:bg-muted transition-colors"
                      >
                        <span className="font-mono text-foreground/90 font-medium">{email}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleUnblock(email)}
                          className="h-7 px-2 text-destructive hover:text-destructive hover:bg-status-error-surface text-xs"
                        >
                          <Trash2 className="w-3.5 h-3.5 mr-1" />
                          Unblock
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </div>
                </CardContent>
              </Card>

              {/* Filter Rules Section */}
              <Card className="bg-card border border-border shadow-none rounded-panel overflow-hidden">
                <CardHeader className="p-6 pb-4">
                  <CardTitle className="font-semibold text-foreground">Email Filter Rules</CardTitle>
                  <CardDescription className="text-muted-foreground">
                    Configure automatic rules to filter, star, or organize incoming mail.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-6 pt-0">
                  {onOpenRules && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        onClose();
                        onOpenRules();
                      }}
                      className="w-full justify-start gap-2"
                    >
                      <Sliders className="size-4 text-muted-foreground" />
                      <span>Open Filter Rule Builder</span>
                    </Button>
                  )}
                </CardContent>
              </Card>
          </div>
          )}

          {/* 4. IMAP & POP TAB (Protocols + App Passwords stacked) */}
          {activeTab === 'imap-pop' && (() => {
            const orgLocked = orgImapPopPolicy?.externalClientsEnabled === false || orgImapPopPolicy?.allowUserOverride === false;
            return (
              <div className="min-w-0 space-y-6">
                <Card className="bg-card border border-border shadow-none rounded-panel overflow-hidden">
                  <CardHeader
                    className="p-6 pb-4 cursor-pointer select-none flex flex-row items-center justify-between gap-4"
                    onClick={() => setImapPopCollapsed(!imapPopCollapsed)}
                  >
                    <div>
                      <CardTitle className="font-semibold text-foreground">IMAP &amp; POP3 Access</CardTitle>
                      <CardDescription className="text-muted-foreground">
                        Configure external mail client protocols and folder limits.
                      </CardDescription>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 w-8 p-0 shrink-0 text-muted-foreground hover:text-foreground"
                      aria-label={imapPopCollapsed ? 'Expand IMAP and POP settings' : 'Collapse IMAP and POP settings'}
                    >
                      <ChevronDown className={cn('size-4 transition-transform duration-200', !imapPopCollapsed && 'rotate-180')} />
                    </Button>
                  </CardHeader>
                  {!imapPopCollapsed && (
                  <CardContent className="p-6 pt-0">
                    <div className="space-y-6 divide-y divide-border max-w-none">
                {orgImapPopPolicy?.externalClientsEnabled === false && (
                  <div className="rounded-lg border border-border bg-muted px-4 py-2.5 text-xs text-foreground/90">
                    <span className="font-semibold text-foreground">Disabled by organization:</span>{' '}
                    Your organization administrator has disabled external IMAP and POP mail clients. Contact your administrator to re-enable external access.
                  </div>
                )}

                {orgImapPopPolicy?.externalClientsEnabled !== false && orgImapPopPolicy?.allowUserOverride === false && (
                  <div className="rounded-lg border border-border bg-muted px-4 py-2.5 text-xs text-foreground/90">
                    <span className="font-semibold text-foreground">Managed by organization:</span>{' '}
                    IMAP &amp; POP settings are locked to your organization&apos;s defaults and cannot be changed per account.
                  </div>
                )}

                {/* Incoming & Outgoing Server Info */}
                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg border border-border bg-muted p-3 text-xs">
                  <div>
                    <dt className="text-muted-foreground">Incoming Mail · IMAP (SSL/TLS)</dt>
                    <dd className="font-medium tabular-nums text-foreground">mx.revlet.me : 993</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Incoming Mail · POP3 (SSL/TLS)</dt>
                    <dd className="font-medium tabular-nums text-foreground">mx.revlet.me : 995</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Outgoing Mail · SMTP (SSL/TLS)</dt>
                    <dd className="font-medium tabular-nums text-foreground">mx.revlet.me : 465</dd>
                  </div>
                </dl>

                {/* POP download */}
                <div className="space-y-4 pt-6 first:pt-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-medium text-foreground">POP3 access &amp; retention</h3>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Download your RevletMail messages into desktop or third-party mail clients over POP3.
                      </p>
                    </div>
                    <a
                      href="https://revlet.me/docs/imap-smtp-configuration/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground underline underline-offset-4"
                    >
                      <span>Learn more</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </a>
                  </div>

                  <div className="space-y-4 pl-0.5">
                    <div className="space-y-2.5">
                      <div className="text-xs font-medium text-foreground/90">1. Status:</div>
                      <div className="space-y-2.5 pl-2">
                        <label className={cn('flex items-center gap-2 text-xs', orgLocked ? 'text-muted-foreground cursor-not-allowed' : 'text-foreground cursor-pointer')}>
                          <input
                            type="radio"
                            name="popStatus"
                            value="disabled"
                            checked={popStatus === 'disabled'}
                            disabled={orgLocked}
                            onChange={() => setPopStatus('disabled')}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          <span>POP is disabled</span>
                        </label>
                        <label className={cn('flex items-center gap-2 text-xs', orgLocked ? 'text-muted-foreground cursor-not-allowed' : 'text-foreground cursor-pointer')}>
                          <input
                            type="radio"
                            name="popStatus"
                            value="all"
                            checked={popStatus === 'all'}
                            disabled={orgLocked}
                            onChange={() => setPopStatus('all')}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          <span>Enable POP for all mail <span className="text-muted-foreground">(even mail that has already been downloaded)</span></span>
                        </label>
                        <label className={cn('flex items-center gap-2 text-xs', orgLocked ? 'text-muted-foreground cursor-not-allowed' : 'text-foreground cursor-pointer')}>
                          <input
                            type="radio"
                            name="popStatus"
                            value="from_now"
                            checked={popStatus === 'from_now'}
                            disabled={orgLocked}
                            onChange={() => setPopStatus('from_now')}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          <span>Enable POP for mail that arrives from now on</span>
                        </label>
                      </div>
                    </div>

                    <div className="space-y-2 pt-1">
                      <label htmlFor="pop-delete-behavior" className="block text-xs font-medium text-foreground/90">
                        2. When messages are accessed with POP
                      </label>
                      <div className="pl-2">
                        <select
                          id="pop-delete-behavior"
                          value={popDeleteBehavior}
                          disabled={orgLocked || popStatus === 'disabled'}
                          onChange={(e) => setPopDeleteBehavior(e.target.value as 'keep' | 'mark_read' | 'archive' | 'delete')}
                          className="h-control w-full max-w-sm rounded-md border border-border bg-card px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
                        >
                          <option value="keep">keep RevletMail&apos;s copy in the Inbox</option>
                          <option value="mark_read">mark RevletMail&apos;s copy as read</option>
                          <option value="archive">archive RevletMail&apos;s copy</option>
                          <option value="delete">delete RevletMail&apos;s copy</option>
                        </select>
                      </div>
                    </div>

                    <div className="pt-1 text-xs text-muted-foreground">
                      <span>3. Configure your email client (e.g. Outlook, Apple Mail, Thunderbird) — </span>
                      <a
                        href="https://revlet.me/docs/imap-smtp-configuration/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 font-medium text-foreground hover:underline underline-offset-4"
                      >
                        <span>Configuration instructions</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                </div>

                {/* IMAP access */}
                <div className="space-y-4 pt-6">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-medium text-foreground">Two-way IMAP synchronization</h3>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Access RevletMail from other clients using IMAP.
                      </p>
                    </div>
                    <a
                      href="https://revlet.me/docs/imap-smtp-configuration/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground underline underline-offset-4"
                    >
                      <span>Learn more</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </a>
                  </div>

                  <div className="space-y-5 pl-0.5">
                    <div className="space-y-2.5">
                      <div className="text-xs font-medium text-foreground/90">Status:</div>
                      <div className="flex flex-wrap gap-5 pl-2">
                        <label className={cn('flex items-center gap-2 text-xs', orgLocked ? 'text-muted-foreground cursor-not-allowed' : 'text-foreground cursor-pointer')}>
                          <input
                            type="radio"
                            name="imapEnabled"
                            checked={imapEnabled === true}
                            disabled={orgLocked}
                            onChange={() => setImapEnabled(true)}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          <span>Enable IMAP</span>
                        </label>
                        <label className={cn('flex items-center gap-2 text-xs', orgLocked ? 'text-muted-foreground cursor-not-allowed' : 'text-foreground cursor-pointer')}>
                          <input
                            type="radio"
                            name="imapEnabled"
                            checked={imapEnabled === false}
                            disabled={orgLocked}
                            onChange={() => setImapEnabled(false)}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          <span>Disable IMAP</span>
                        </label>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      <div className="text-xs font-medium text-foreground/90">When I mark a message in IMAP as deleted:</div>
                      <div className="space-y-2.5 pl-2">
                        <label className={cn('flex items-center gap-2 text-xs', orgLocked || !imapEnabled ? 'text-muted-foreground cursor-not-allowed' : 'text-foreground cursor-pointer')}>
                          <input
                            type="radio"
                            name="imapAutoExpunge"
                            checked={imapAutoExpunge === true}
                            disabled={orgLocked || !imapEnabled}
                            onChange={() => setImapAutoExpunge(true)}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          <span>Auto-Expunge on — Immediately update the server. <span className="text-muted-foreground">(default)</span></span>
                        </label>
                        <label className={cn('flex items-center gap-2 text-xs', orgLocked || !imapEnabled ? 'text-muted-foreground cursor-not-allowed' : 'text-foreground cursor-pointer')}>
                          <input
                            type="radio"
                            name="imapAutoExpunge"
                            checked={imapAutoExpunge === false}
                            disabled={orgLocked || !imapEnabled}
                            onChange={() => setImapAutoExpunge(false)}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          <span>Auto-Expunge off — Wait for the client to update the server.</span>
                        </label>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      <div className="text-xs font-medium text-foreground/90">
                        When a message is marked as deleted and expunged from the last visible IMAP folder:
                      </div>
                      <div className="space-y-2.5 pl-2">
                        <label className={cn('flex items-center gap-2 text-xs', orgLocked || !imapEnabled || imapAutoExpunge ? 'text-muted-foreground cursor-not-allowed' : 'text-foreground cursor-pointer')}>
                          <input
                            type="radio"
                            name="imapExpungeAction"
                            value="archive"
                            checked={imapExpungeAction === 'archive'}
                            disabled={orgLocked || !imapEnabled || imapAutoExpunge}
                            onChange={() => setImapExpungeAction('archive')}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          <span>Archive the message <span className="text-muted-foreground">(default)</span></span>
                        </label>
                        <label className={cn('flex items-center gap-2 text-xs', orgLocked || !imapEnabled || imapAutoExpunge ? 'text-muted-foreground cursor-not-allowed' : 'text-foreground cursor-pointer')}>
                          <input
                            type="radio"
                            name="imapExpungeAction"
                            value="trash"
                            checked={imapExpungeAction === 'trash'}
                            disabled={orgLocked || !imapEnabled || imapAutoExpunge}
                            onChange={() => setImapExpungeAction('trash')}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          <span>Move the message to the Trash</span>
                        </label>
                        <label className={cn('flex items-center gap-2 text-xs', orgLocked || !imapEnabled || imapAutoExpunge ? 'text-muted-foreground cursor-not-allowed' : 'text-foreground cursor-pointer')}>
                          <input
                            type="radio"
                            name="imapExpungeAction"
                            value="delete_forever"
                            checked={imapExpungeAction === 'delete_forever'}
                            disabled={orgLocked || !imapEnabled || imapAutoExpunge}
                            onChange={() => setImapExpungeAction('delete_forever')}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          <span>Immediately delete the message forever</span>
                        </label>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-medium text-foreground/90">Folder size limits</div>
                      <div className="space-y-2 pl-2">
                        <label className={cn('flex items-center gap-2 text-xs', orgLocked || !imapEnabled ? 'text-muted-foreground cursor-not-allowed' : 'text-foreground cursor-pointer')}>
                          <input
                            type="radio"
                            name="imapFolderLimitMode"
                            checked={imapFolderSizeLimit === 'unlimited'}
                            disabled={orgLocked || !imapEnabled}
                            onChange={() => setImapFolderSizeLimit('unlimited')}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          <span>Do not limit the number of messages in an IMAP folder <span className="text-muted-foreground">(default)</span></span>
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className={cn('flex items-center gap-2 text-xs', orgLocked || !imapEnabled ? 'text-muted-foreground cursor-not-allowed' : 'text-foreground cursor-pointer')}>
                            <input
                              type="radio"
                              name="imapFolderLimitMode"
                              checked={imapFolderSizeLimit !== 'unlimited'}
                              disabled={orgLocked || !imapEnabled}
                              onChange={() => setImapFolderSizeLimit(1000)}
                              className="h-3.5 w-3.5 accent-primary"
                            />
                            <span>Limit IMAP folders to contain no more than this many messages</span>
                          </label>
                          <select
                            aria-label="IMAP folder size limit"
                            value={imapFolderSizeLimit === 'unlimited' ? 1000 : imapFolderSizeLimit}
                            disabled={orgLocked || !imapEnabled || imapFolderSizeLimit === 'unlimited'}
                            onChange={(e) => setImapFolderSizeLimit(Number(e.target.value) as 1000 | 2000 | 5000 | 10000)}
                            className="h-8 rounded-md border border-border bg-card px-2 text-xs font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
                          >
                            <option value={1000}>1,000</option>
                            <option value={2000}>2,000</option>
                            <option value={5000}>5,000</option>
                            <option value={10000}>10,000</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    <div className="pt-1 text-xs text-muted-foreground">
                      <span>Configure your email client (e.g. Outlook, Thunderbird, iPhone) — </span>
                      <a
                        href="https://revlet.me/docs/imap-smtp-configuration/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 font-medium text-foreground hover:underline underline-offset-4"
                      >
                        <span>Configuration instructions</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                </div>
                    </div>
                  </CardContent>
                  )}
                </Card>

                <Card className="bg-card border border-border shadow-none rounded-panel overflow-hidden">
                  <CardHeader className="p-6 pb-4">
                    <CardTitle className="font-semibold text-foreground">App Passwords</CardTitle>
                    <CardDescription className="text-muted-foreground">
                      Generate device-specific passwords for IMAP, POP3, and SMTP clients.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-6 pt-0">
                    {currentUser?.email && <DevicePasswords key={currentUser.email} email={currentUser.email} />}
                  </CardContent>
                </Card>
              </div>
            );
          })()}

          {activeTab === 'import' && (
            <div className="space-y-6">
              <Card className="bg-card border border-border shadow-none rounded-panel overflow-hidden">
                <CardHeader className="p-6 pb-4">
                  <CardTitle className="font-semibold text-foreground flex items-center gap-2">
                    <FolderArchive className="size-5" />
                    Self-Service Email Import
                  </CardTitle>
                  <CardDescription className="text-muted-foreground">
                    Import messages from `.mbox` (Google Takeout / Thunderbird) or `.eml` files directly into your inbox.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-6 pt-0 space-y-4">
                  {currentUser?.allowUserSelfMigration !== true ? (
                    <div className="rounded-lg border border-border bg-muted/40 p-4 text-xs space-y-2">
                      <p className="font-medium text-foreground">Self-service import is disabled by your organization.</p>
                      <p className="text-muted-foreground">
                        Your organization administrator has not enabled &quot;Allow users to import .eml and .mbox files into their own inbox&quot;. Please contact your administrator or use organization-wide migrations in Revlet Admin Center.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="rounded-lg border border-border bg-background p-4 text-xs space-y-1">
                        <p className="font-medium text-foreground">Archive File Guidelines</p>
                        <p className="text-muted-foreground">
                          Upload `.mbox` or `.eml` archives up to 25 MB. Messages are parsed and imported directly into your INBOX.
                        </p>
                      </div>

                      <label className="flex flex-col items-center justify-center p-8 border border-dashed border-border rounded-lg cursor-pointer hover:bg-muted/30 transition-colors">
                        <Upload className="w-6 h-6 text-muted-foreground mb-2" />
                        <span className="text-xs font-medium text-foreground">{importFile ? importFile.name : "Choose .mbox or .eml file"}</span>
                        <span className="text-[11px] text-muted-foreground mt-1">Supports standard .mbox and .eml up to 25 MB</span>
                        <input
                          type="file"
                          accept=".mbox,.eml"
                          className="hidden"
                          onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                        />
                      </label>

                      {importError && (
                        <div className="p-3 rounded-lg bg-status-error-surface border border-status-error/30 text-xs text-status-error flex items-center gap-2">
                          <AlertCircle className="size-4 shrink-0" />
                          <span>{importError}</span>
                        </div>
                      )}

                      {importResult && (
                        <div className="flex items-center gap-2 p-3 rounded-lg bg-status-success-surface border border-status-success/30 text-xs text-status-success">
                          <CheckCircle2 className="size-4 shrink-0" />
                          <span>Imported {importResult.imported} of {importResult.totalFound} message(s) into INBOX.</span>
                        </div>
                      )}

                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          onClick={() => void handleStartImport()}
                          disabled={!importFile || isImporting}
                          className="h-9 text-xs"
                        >
                          {isImporting && <Loader2 className="size-4 mr-1.5 animate-spin" />}
                          {isImporting ? 'Importing...' : 'Start Import'}
                        </Button>
                        {importFile && !isImporting && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => { setImportFile(null); setImportResult(null); setImportError(null); }}
                            className="h-9 text-xs"
                          >
                            Clear
                          </Button>
                        )}
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

              </section>
            </div>
            <footer className="shrink-0 border-t border-border bg-card px-5 pt-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6 lg:pb-3.5">
              <div className="flex flex-wrap items-center justify-end gap-2">
                {(hasUnsavedChanges || imapPopDirty) && (
                  <p role="status" className="mr-auto min-w-0 text-xs font-medium text-muted-foreground">
                    Unsaved changes
                  </p>
                )}
                <div className="flex items-center gap-2">
                  <Button type="button" variant="outline" onClick={requestClose} disabled={busy} className="h-control shrink-0 rounded-lg border-border bg-card px-4 text-xs font-medium text-foreground hover:bg-muted">
                    {hasUnsavedChanges || imapPopDirty ? 'Cancel' : 'Close'}
                  </Button>
                  {passwordTab ? (
                    <Button type="button" onClick={() => void handleUpdatePassword()} loading={isUpdatingPassword} disabled={busy || !passwordDirty} className="h-control shrink-0 rounded-lg px-4 text-xs font-medium">
                      {isUpdatingPassword ? 'Updating…' : 'Update password'}
                    </Button>
                  ) : showSave ? (
                    <Button type="button" onClick={handleSaveAll} loading={isSaving} disabled={busy || !canSaveSettings} className="h-control shrink-0 rounded-lg px-4 text-xs font-medium">
                      {isSaving ? 'Saving…' : 'Save changes'}
                    </Button>
                  ) : null}
                </div>
              </div>
            </footer>
          </TabsContent>
        </div>
        </Tabs>
        <AlertDialog open={confirmClose} onOpenChange={setConfirmClose}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Discard unsaved settings?</AlertDialogTitle>
              <AlertDialogDescription>Your unsaved edits will be lost when you close Settings.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep editing</AlertDialogCancel>
              <AlertDialogAction onClick={closeSettings} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Discard changes</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        {security.dialog}
        <Dialog open={isPasswordConfirmOpen} onOpenChange={setIsPasswordConfirmOpen}>
          <DialogContent className="max-w-sm bg-card border border-border">
            <DialogTitle className="font-headline text-base font-semibold text-foreground">
              Change mailbox password?
            </DialogTitle>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Are you sure you want to update your mailbox password? You will need to use the new password the next time you sign in.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => setIsPasswordConfirmOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-8 bg-primary hover:bg-primary/90 text-primary-foreground text-xs"
                onClick={() => void confirmUpdatePassword()}
              >
                Update password
              </Button>
            </div>
          </DialogContent>
        </Dialog>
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

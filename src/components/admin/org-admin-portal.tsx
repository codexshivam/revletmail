"use client";

import React, { useState, useMemo } from 'react';
import { useRevletMail } from '@/context/revlet-mail-context';
import { RevletLogo } from '@/components/brand/revlet-logo';
import { AwsSesDnsService } from '@/services/aws-ses-dns';
import { StalwartAdminService } from '@/services/stalwart-admin';
import { EphemeralPurgeEngine } from '@/services/ephemeral-purge';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/hooks/use-toast';
import { GroupAlias, MailboxRole } from '@/types/schema';
import {
  Globe,
  Users,
  AtSign,
  Activity,
  Plus,
  Copy,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Upload,
  Search,
  ShieldCheck,
  Clock,
  RefreshCw,
  Mail,
  ArrowRight,
  Terminal,
  Building2,
  Sparkles,
  Play,
  RotateCcw,
  UserPlus,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export type AdminTabId = 'domains' | 'mailboxes' | 'aliases' | 'health';

const SAMPLE_CSV_CONTENT = `name,primary_email,role,department,aliases,temp_password
Dr. Suman Thapa,suman.thapa@apex.edu.np,TEACHER,Physics,"dean.science@apex.edu.np,physics.lab@apex.edu.np",Apex#2026!St
Meera Joshi,meera.joshi@apex.edu.np,STAFF,Library & Archives,"library@apex.edu.np,archives@apex.edu.np",Apex#2026!Lb
Rohan Adhikari,rohan.adhikari@apex.edu.np,STUDENT,Grade 12 - Section B,"student.council@apex.edu.np",Apex#2026!R1`;

export function OrgAdminPortal({
  onSwitchToWebmail,
  initialTab = 'domains',
}: {
  onSwitchToWebmail?: () => void;
  initialTab?: AdminTabId;
}) {
  const {
    organizations,
    activeOrg,
    setActiveOrgId,
    updateOrgPolicy,
    orgDomains,
    addDomain,
    verifyDomainDns,
    setDomainCatchAll,
    orgMailboxes,
    setActiveMailboxId,
    createMailbox,
    toggleMailboxActive,
    bulkImportCsvMailboxes,
    orgEmailAliases,
    addEmailAlias,
    toggleAliasSendAs,
    deleteEmailAlias,
    orgGroupAliases,
    createGroupAlias,
    updateGroupMembers,
    deleteGroupAlias,
    stalwartSyncLogs,
    deliveryLogs,
    purgeReports,
    triggerEphemeralPurgeNow,
    simulateSesBounceWebhook,
    resetDemoState,
  } = useRevletMail();
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<AdminTabId>(initialTab);

  // Domain Tab State
  const [selectedDomainId, setSelectedDomainId] = useState<string>('');
  const [isAddDomainOpen, setIsAddDomainOpen] = useState(false);
  const [newDomainName, setNewDomainName] = useState('');

  // People Directory (`mailboxes`) Tab State
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [peopleSearch, setPeopleSearch] = useState('');
  const [isCreateMailboxOpen, setIsCreateMailboxOpen] = useState(false);
  const [mbDisplayName, setMbDisplayName] = useState('');
  const [mbPrimaryPrefix, setMbPrimaryPrefix] = useState('');
  const [mbRole, setMbRole] = useState<MailboxRole>('TEACHER');
  const [mbDept, setMbDept] = useState('Computer Science');
  const [mbInitialAliases, setMbInitialAliases] = useState('');

  // Quick Add 1-to-1 Alias Modal State
  const [isAddAliasOpen, setIsAddAliasOpen] = useState(false);
  const [aliasTargetMailboxId, setAliasTargetMailboxId] = useState<string>('');
  const [newAliasAddress, setNewAliasAddress] = useState('');
  const [newAliasDisplayName, setNewAliasDisplayName] = useState('');
  const [newAliasCanSendAs, setNewAliasCanSendAs] = useState(true);

  // Bulk CSV Import Modal State
  const [isCsvModalOpen, setIsCsvModalOpen] = useState(false);
  const [csvText, setCsvText] = useState(SAMPLE_CSV_CONTENT);

  // Aliases & Group Lists Hub State
  const [aliasSearch, setAliasSearch] = useState('');
  const [isCreateGroupOpen, setIsCreateGroupOpen] = useState(false);
  const [grpEmailPrefix, setGrpEmailPrefix] = useState('');
  const [grpName, setGrpName] = useState('');
  const [grpMembersText, setGrpMembersText] = useState('');
  const [editingGroup, setEditingGroup] = useState<GroupAlias | null>(null);
  const [editGroupMembersText, setEditGroupMembersText] = useState('');

  const selectedDomain = useMemo(() => {
    return (
      orgDomains.find((d) => d.id === selectedDomainId) ||
      orgDomains[0] ||
      null
    );
  }, [orgDomains, selectedDomainId]);

  const dnsRecords = useMemo(() => {
    if (!selectedDomain) return [];
    return AwsSesDnsService.getRequiredDnsRecords(selectedDomain);
  }, [selectedDomain]);

  const departments = useMemo(() => {
    return Array.from(
      new Set(orgMailboxes.map((m) => m.department_group).filter(Boolean))
    );
  }, [orgMailboxes]);

  const filteredMailboxes = useMemo(() => {
    return orgMailboxes.filter((mb) => {
      if (roleFilter !== 'ALL' && mb.role !== roleFilter) return false;
      if (deptFilter !== 'ALL' && mb.department_group !== deptFilter) return false;
      const q = peopleSearch.trim().toLowerCase();
      if (!q) return true;
      const mbAliases = orgEmailAliases.filter((a) => a.mailbox_id === mb.id);
      return (
        mb.display_name.toLowerCase().includes(q) ||
        mb.primary_email.toLowerCase().includes(q) ||
        mb.department_group.toLowerCase().includes(q) ||
        mbAliases.some((a) => a.alias_email.toLowerCase().includes(q))
      );
    });
  }, [orgMailboxes, orgEmailAliases, roleFilter, deptFilter, peopleSearch]);

  const filteredIndividualAliases = useMemo(() => {
    const q = aliasSearch.trim().toLowerCase();
    if (!q) return orgEmailAliases;
    return orgEmailAliases.filter((a) => {
      const targetMb = orgMailboxes.find((m) => m.id === a.mailbox_id);
      return (
        a.alias_email.toLowerCase().includes(q) ||
        a.display_name.toLowerCase().includes(q) ||
        targetMb?.primary_email.toLowerCase().includes(q)
      );
    });
  }, [orgEmailAliases, orgMailboxes, aliasSearch]);

  const copyText = (value: string, label: string) => {
    navigator.clipboard.writeText(value);
    toast({
      title: `Copied ${label}`,
      description: value,
    });
  };

  // Handlers
  const handleAddDomain = () => {
    if (!newDomainName.trim().includes('.')) {
      toast({
        title: 'Invalid Domain Name',
        description: 'Enter a valid domain such as school.edu.np',
        variant: 'destructive',
      });
      return;
    }
    const created = addDomain(newDomainName);
    setSelectedDomainId(created.id);
    setNewDomainName('');
    setIsAddDomainOpen(false);
    toast({
      title: 'Domain Registered & AWS SES DKIM Tokens Generated',
      description: `Created 3 Easy DKIM CNAME tokens via AWS SES CreateEmailIdentity for ${created.domain_name}.`,
    });
  };

  const handleCreateMailbox = () => {
    const domain = selectedDomain || orgDomains[0];
    if (!domain || !mbPrimaryPrefix.trim() || !mbDisplayName.trim()) return;
    const primaryEmail = mbPrimaryPrefix.includes('@')
      ? mbPrimaryPrefix.trim().toLowerCase()
      : `${mbPrimaryPrefix.trim().toLowerCase()}@${domain.domain_name}`;

    const parsedAliases = mbInitialAliases
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .map((s) => (s.includes('@') ? s : `${s}@${domain.domain_name}`));

    const mb = createMailbox({
      primary_email: primaryEmail,
      display_name: mbDisplayName,
      role: mbRole,
      department_group: mbDept,
      domain_id: domain.id,
      aliases: parsedAliases,
    });

    setMbDisplayName('');
    setMbPrimaryPrefix('');
    setMbInitialAliases('');
    setIsCreateMailboxOpen(false);
    toast({
      title: 'Mailbox & Stalwart Principal Provisioned',
      description: `POST /api/principal created ${mb.primary_email} with ${parsedAliases.length} alias(es).`,
    });
  };

  const handleOpenQuickAddAlias = (mailboxId?: string) => {
    const targetId = mailboxId || orgMailboxes[0]?.id || '';
    setAliasTargetMailboxId(targetId);
    const mb = orgMailboxes.find((m) => m.id === targetId);
    const domainName = selectedDomain?.domain_name || 'apex.edu.np';
    setNewAliasAddress(`alias@${domainName}`);
    setNewAliasDisplayName(mb ? `${mb.display_name} Office` : 'Official Alias');
    setNewAliasCanSendAs(true);
    setIsAddAliasOpen(true);
  };

  const handleConfirmAddAlias = () => {
    if (!aliasTargetMailboxId || !newAliasAddress.includes('@')) return;
    const created = addEmailAlias({
      mailbox_id: aliasTargetMailboxId,
      alias_email: newAliasAddress,
      display_name: newAliasDisplayName,
      can_send_as: newAliasCanSendAs,
    });
    setIsAddAliasOpen(false);
    toast({
      title: '1-to-1 Alias & JMAP Identity Synced',
      description: `PATCH /api/principal attached ${created.alias_email} (Send-As: ${created.can_send_as}).`,
    });
  };

  const handleRunCsvImport = () => {
    const lines = csvText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) return;

    const dataLines = lines[0].toLowerCase().startsWith('name,')
      ? lines.slice(1)
      : lines;

    const parsedRows = dataLines.map((line) => {
      // Handle quoted comma-separated aliases field: name,primary_email,role,department,"alias1,alias2",temp_password
      const parts: string[] = [];
      let current = '';
      let inQuotes = false;
      for (const ch of line) {
        if (ch === '"') {
          inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) {
          parts.push(current.trim());
          current = '';
        } else {
          current += ch;
        }
      }
      parts.push(current.trim());

      const [name, primary_email, roleRaw, department, aliasesRaw, temp_password] =
        parts;
      const role = (
        ['ORG_ADMIN', 'TEACHER', 'STUDENT', 'STAFF', 'MEMBER'].includes(
          (roleRaw || '').toUpperCase()
        )
          ? (roleRaw || '').toUpperCase()
          : 'MEMBER'
      ) as MailboxRole;

      const aliases = (aliasesRaw || '')
        .split(',')
        .map((a) => a.trim().toLowerCase())
        .filter(Boolean);

      return {
        name: name || 'Imported User',
        primary_email: (primary_email || '').toLowerCase(),
        role,
        department: department || 'General',
        aliases,
        temp_password,
      };
    });

    const result = bulkImportCsvMailboxes(parsedRows);
    setIsCsvModalOpen(false);
    toast({
      title: 'Bulk CSV Directory & Alias Import Complete',
      description: `Provisioned ${result.importedMailboxes} primary mailboxes and ${result.importedAliases} 1-to-1 aliases in Stalwart.`,
    });
  };

  const handleCreateGroupList = () => {
    const domain = selectedDomain || orgDomains[0];
    if (!domain || !grpEmailPrefix.trim() || !grpName.trim()) return;
    const groupEmail = grpEmailPrefix.includes('@')
      ? grpEmailPrefix.trim().toLowerCase()
      : `${grpEmailPrefix.trim().toLowerCase()}@${domain.domain_name}`;

    const members = grpMembersText
      .split(/[\n,]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes('@'));

    const created = createGroupAlias({
      domain_id: domain.id,
      group_email: groupEmail,
      name: grpName,
      member_emails: members,
    });

    setGrpEmailPrefix('');
    setGrpName('');
    setGrpMembersText('');
    setIsCreateGroupOpen(false);
    toast({
      title: '1-to-Many Group Mailing List Provisioned',
      description: `POST /api/principal ("type": "list") created ${created.group_email} with ${created.member_emails.length} members.`,
    });
  };

  const handleSaveGroupMembers = () => {
    if (!editingGroup) return;
    const members = editGroupMembersText
      .split(/[\n,]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes('@'));
    updateGroupMembers(editingGroup.id, members);
    setEditingGroup(null);
    toast({
      title: 'Group Mailing List Updated',
      description: `PATCH /api/principal/${editingGroup.group_email} synced ${members.length} member mailboxes.`,
    });
  };

  const navItems: { id: AdminTabId; title: string; icon: React.ElementType; badge?: string }[] = [
    {
      id: 'domains',
      title: 'Domains & DNS Setup',
      icon: Globe,
      badge: `${orgDomains.length}`,
    },
    {
      id: 'mailboxes',
      title: 'People Directory',
      icon: Users,
      badge: `${orgMailboxes.length}`,
    },
    {
      id: 'aliases',
      title: 'Aliases & Group Lists',
      icon: AtSign,
      badge: `${orgEmailAliases.length + orgGroupAliases.length}`,
    },
    {
      id: 'health',
      title: 'Quota & 21d Retention',
      icon: Activity,
    },
  ];

  const monthlyPercent = Math.min(
    100,
    Math.round((activeOrg.monthly_sent_count / activeOrg.monthly_outbound_limit) * 100)
  );
  const dailyPercent = Math.min(
    100,
    Math.round((activeOrg.daily_sent_count / activeOrg.daily_outbound_limit) * 100)
  );

  return (
    <div className="h-screen w-full flex bg-white overflow-hidden">
      {/* 1. REVLET CONSOLE RECURSIVE SIDEBAR (`bg-slate-50 border-r border-slate-200`) */}
      <aside className="w-64 bg-slate-50 border-r border-slate-200 flex flex-col shrink-0 select-none h-screen">
        <div className="p-5 pb-4 border-b border-slate-200/80 flex items-center justify-between">
          <RevletLogo
            size="sm"
            subtitle="Org Directory & Control Plane"
            badgeText="ADMIN"
          />
        </div>

        <nav className="flex-1 px-3.5 py-4 space-y-1 overflow-y-auto">
          <div className="px-2.5 pb-1.5 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
            Mail Infrastructure
          </div>
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={cn(
                  'w-full flex items-center justify-between px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-all group',
                  isActive
                    ? 'bg-white text-[#191C1E] shadow-xs border border-slate-200/80'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-[#191C1E]'
                )}
              >
                <div className="flex items-center gap-3 truncate">
                  <item.icon
                    className={cn(
                      'w-3.5 h-3.5 shrink-0 transition-colors',
                      isActive
                        ? 'text-[#191C1E]'
                        : 'text-slate-400 group-hover:text-slate-600'
                    )}
                  />
                  <span className="truncate">{item.title}</span>
                </div>
                {item.badge && (
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-200/70 text-slate-700">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Architecture Summary & Reset */}
        <div className="p-3.5 border-t border-slate-200/80 bg-slate-50 space-y-2.5 shrink-0">
          <div className="p-3 rounded-lg bg-white border border-slate-200/90 space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between font-semibold text-slate-800">
              <span>Zero-Billing Policy</span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                {activeOrg.status}
              </span>
            </div>
            <p className="text-slate-500 leading-relaxed">
              Stalwart JMAP + RocksDB + Cloudflare R2 + AWS SES v2 Outbound Relay
            </p>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              resetDemoState();
              toast({
                title: 'Control Plane Reset to Default Seed State',
                description: 'Restored initial organizations, aliases, and >21d test messages.',
              });
            }}
            className="w-full h-8 text-xs text-slate-600 border-slate-200 bg-white hover:bg-slate-100 gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Seed Data</span>
          </Button>
        </div>
      </aside>

      {/* 2. MAIN CONTENT COLUMN */}
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden bg-white">
        {/* TOP HEADER (Revlet 56px TopHeader style) */}
        <header className="h-14 border-b border-slate-200 bg-white/95 backdrop-blur-md flex items-center justify-between px-6 shrink-0">
          <div className="flex items-center gap-3">
            <Select value={activeOrg.id} onValueChange={setActiveOrgId}>
              <SelectTrigger className="h-9 w-[240px] text-xs font-semibold border-slate-200 bg-slate-50 text-slate-900">
                <Building2 className="w-3.5 h-3.5 mr-1.5 text-slate-500" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {organizations.map((org) => (
                  <SelectItem key={org.id} value={org.id} className="text-xs">
                    {org.name} ({org.code})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Badge
              variant="outline"
              className="hidden sm:inline-flex font-mono text-[11px] bg-slate-50 text-slate-700 border-slate-200"
            >
              {activeOrg.code}
            </Badge>

            <Badge
              variant="outline"
              className={cn(
                'text-[11px] font-semibold',
                activeOrg.retention_policy === 'EPHEMERAL_21D'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-200'
              )}
            >
              {activeOrg.retention_policy === 'EPHEMERAL_21D'
                ? 'Policy: 21-Day Ephemeral'
                : 'Policy: Permanent Storage'}
            </Badge>
          </div>

          <div className="flex items-center gap-2.5">
            {onSwitchToWebmail && (
              <Button
                onClick={onSwitchToWebmail}
                className="h-9 px-4 bg-slate-900 hover:bg-black text-white font-bold text-xs gap-2 shadow-xs"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Open JMAP Webmail</span>
              </Button>
            )}
          </div>
        </header>

        {/* MAIN SCROLLABLE CANVAS (`bg-[#F8FAFC]`) */}
        <main className="flex-1 overflow-y-auto custom-scrollbar bg-[#F8FAFC] p-6 md:p-8">
          <div className="max-w-6xl mx-auto space-y-6">
            {/* ================================================================
                TAB 1: DOMAINS & DNS SETUP (PRD 5.3.1)
               ================================================================ */}
            {activeTab === 'domains' && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="text-2xl sm:text-3xl font-headline font-bold text-slate-900">
                      Domains &amp; DNS Onboarding
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-500 mt-1">
                      Configure Stalwart MX ingress, SPF, AWS SES v2 Easy DKIM CNAME tokens, and
                      Domain Catch-All fallback routing.
                    </p>
                  </div>
                  <Button
                    onClick={() => setIsAddDomainOpen(true)}
                    className="bg-slate-900 hover:bg-black text-white font-bold h-10 px-5 text-xs gap-2"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Custom Domain</span>
                  </Button>
                </div>

                {/* Domain Selector Pills */}
                <div className="flex items-center gap-2 flex-wrap">
                  {orgDomains.map((dom) => {
                    const isSelected = selectedDomain?.id === dom.id;
                    return (
                      <button
                        key={dom.id}
                        type="button"
                        onClick={() => setSelectedDomainId(dom.id)}
                        className={cn(
                          'px-3.5 py-2 rounded-lg border text-xs font-semibold flex items-center gap-2 transition-all',
                          isSelected
                            ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        )}
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span className="font-mono">{dom.domain_name}</span>
                        <span
                          className={cn(
                            'text-[10px] px-1.5 py-0.2 rounded',
                            dom.status === 'ACTIVE'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-amber-500/20 text-amber-300'
                          )}
                        >
                          {dom.status}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {selectedDomain && (
                  <>
                    {/* Domain Catch-All Routing Card (PRD 4.1.4 & 5.3.1) */}
                    <Card className="bg-white border-slate-200 shadow-xs">
                      <CardContent className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <h3 className="font-headline font-bold text-sm text-slate-900">
                              Domain Catch-All Routing (
                              <code className="font-mono text-blue-600">
                                @{selectedDomain.domain_name}
                              </code>
                              )
                            </h3>
                            <Badge
                              variant="outline"
                              className={cn(
                                'text-[10px]',
                                selectedDomain.catch_all_mailbox_id
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                              )}
                            >
                              {selectedDomain.catch_all_mailbox_id
                                ? 'Enabled in Stalwart'
                                : 'Disabled'}
                            </Badge>
                          </div>
                          <p className="text-xs text-slate-500 max-w-2xl">
                            When enabled, Stalwart appends{' '}
                            <code className="font-mono font-semibold text-slate-700">
                              &quot;@{selectedDomain.domain_name}&quot;
                            </code>{' '}
                            to the designated fallback mailbox&apos;s <code className="font-mono">emails</code>{' '}
                            array via <code className="font-mono">PATCH /api/principal</code> so unmatched
                            addresses are never bounced.
                          </p>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <Select
                            value={selectedDomain.catch_all_mailbox_id || 'DISABLED'}
                            onValueChange={(val) => {
                              const nextId = val === 'DISABLED' ? null : val;
                              setDomainCatchAll(selectedDomain.id, nextId);
                              toast({
                                title: nextId
                                  ? 'Catch-All Provisioned in Stalwart'
                                  : 'Catch-All Disabled',
                                description: nextId
                                  ? `Appended "@${selectedDomain.domain_name}" to target mailbox principal.`
                                  : `Removed "@${selectedDomain.domain_name}" from principal emails.`,
                              });
                            }}
                          >
                            <SelectTrigger className="h-9 w-[240px] text-xs font-mono bg-slate-50 border-slate-200">
                              <SelectValue placeholder="Select fallback mailbox..." />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="DISABLED" className="text-xs">
                                Disabled (Reject unmatched @domain)
                              </SelectItem>
                              {orgMailboxes.map((mb) => (
                                <SelectItem
                                  key={mb.id}
                                  value={mb.id}
                                  className="text-xs font-mono"
                                >
                                  {mb.primary_email} ({mb.display_name})
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </CardContent>
                    </Card>

                    {/* Copyable MX, SPF, DMARC & 3 AWS SES DKIM CNAME Records Table */}
                    <Card className="bg-white border-slate-200 shadow-xs overflow-hidden">
                      <CardHeader className="px-6 py-4 bg-slate-50/70 border-b border-slate-200 flex flex-row items-center justify-between">
                        <div>
                          <CardTitle className="font-headline text-base font-bold text-slate-900">
                            Required DNS Records for {selectedDomain.domain_name}
                          </CardTitle>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Click any record host or value to copy. Includes Stalwart MX + SPF + 3 AWS
                            SES v2 Easy DKIM CNAME tokens.
                          </p>
                        </div>
                        <Button
                          size="sm"
                          onClick={() => {
                            verifyDomainDns(selectedDomain.id);
                            toast({
                              title: 'DNS & AWS SES DKIM Verified',
                              description: `${selectedDomain.domain_name} is now ACTIVE (DKIM_STATUS = SUCCESS).`,
                            });
                          }}
                          className="bg-slate-900 hover:bg-black text-white font-bold text-xs h-9 px-4 gap-1.5"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Verify DNS Records</span>
                        </Button>
                      </CardHeader>
                      <CardContent className="p-0">
                        <Table>
                          <TableHeader>
                            <TableRow className="bg-slate-50/60">
                              <TableHead className="text-[11px] font-semibold">
                                Category
                              </TableHead>
                              <TableHead className="text-[11px] font-semibold">
                                Type
                              </TableHead>
                              <TableHead className="text-[11px] font-semibold">
                                Host / Name
                              </TableHead>
                              <TableHead className="text-[11px] font-semibold">
                                Value / Target (Click to Copy)
                              </TableHead>
                              <TableHead className="text-[11px] font-semibold text-right">
                                Status
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {dnsRecords.map((rec) => (
                              <TableRow key={rec.id} className="text-xs">
                                <TableCell className="font-semibold text-slate-900">
                                  {rec.category}
                                  <p className="text-[10px] font-normal text-slate-400">
                                    {rec.description}
                                  </p>
                                </TableCell>
                                <TableCell>
                                  <Badge
                                    variant="outline"
                                    className="font-mono text-[10px] bg-slate-50 border-slate-200"
                                  >
                                    {rec.type}
                                    {rec.priority ? ` (${rec.priority})` : ''}
                                  </Badge>
                                </TableCell>
                                <TableCell>
                                  <button
                                    type="button"
                                    onClick={() => copyText(rec.host, 'DNS Host')}
                                    className="font-mono text-[11px] text-slate-700 hover:text-blue-600 inline-flex items-center gap-1.5 text-left"
                                  >
                                    <span className="truncate max-w-[210px]">
                                      {rec.host}
                                    </span>
                                    <Copy className="w-3 h-3 text-slate-400 shrink-0" />
                                  </button>
                                </TableCell>
                                <TableCell>
                                  <button
                                    type="button"
                                    onClick={() => copyText(rec.value, 'DNS Value')}
                                    className="font-mono text-[11px] text-slate-800 hover:text-blue-600 inline-flex items-center gap-1.5 text-left bg-slate-50 px-2 py-1 rounded border border-slate-200/80"
                                  >
                                    <span className="truncate max-w-[280px]">
                                      {rec.value}
                                    </span>
                                    <Copy className="w-3 h-3 text-slate-400 shrink-0" />
                                  </button>
                                </TableCell>
                                <TableCell className="text-right">
                                  {rec.verified ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                                      <CheckCircle2 className="w-3 h-3" />
                                      Verified
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold">
                                      <AlertTriangle className="w-3 h-3" />
                                      Pending DNS
                                    </span>
                                  )}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </CardContent>
                    </Card>
                  </>
                )}
              </div>
            )}

            {/* ================================================================
                TAB 2: PEOPLE DIRECTORY / MAILBOXES (PRD 5.3.2)
               ================================================================ */}
            {activeTab === 'mailboxes' && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="text-2xl sm:text-3xl font-headline font-bold text-slate-900">
                      People Directory (Mailboxes)
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-500 mt-1">
                      Manage primary JMAP accounts, role &amp; department tags, inline 1-to-1 aliases,
                      and one-pass Bulk CSV provisioning.
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <Button
                      variant="outline"
                      onClick={() => setIsCsvModalOpen(true)}
                      className="h-10 px-4 bg-white border-slate-200 hover:bg-slate-50 text-slate-800 font-semibold text-xs gap-2"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Bulk CSV Import</span>
                    </Button>
                    <Button
                      onClick={() => setIsCreateMailboxOpen(true)}
                      className="h-10 px-5 bg-slate-900 hover:bg-black text-white font-bold text-xs gap-2"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Create Mailbox</span>
                    </Button>
                  </div>
                </div>

                {/* Filter Bar: Role, Department, and Search */}
                <Card className="bg-white border-slate-200 shadow-xs">
                  <CardContent className="p-4 flex flex-col md:flex-row items-center justify-between gap-3">
                    <div className="relative flex-1 w-full">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <Input
                        value={peopleSearch}
                        onChange={(e) => setPeopleSearch(e.target.value)}
                        placeholder="Search by name, primary email, alias (e.g. admissions@), or department..."
                        className="h-9 pl-8 text-xs bg-slate-50/70 border-slate-200"
                      />
                    </div>

                    <div className="flex items-center gap-2 w-full md:w-auto">
                      <Select value={roleFilter} onValueChange={setRoleFilter}>
                        <SelectTrigger className="h-9 w-[150px] text-xs bg-white border-slate-200">
                          <SelectValue placeholder="Filter Role" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ALL" className="text-xs">
                            All Roles
                          </SelectItem>
                          <SelectItem value="ORG_ADMIN" className="text-xs">
                            Org Admin
                          </SelectItem>
                          <SelectItem value="TEACHER" className="text-xs">
                            Teacher
                          </SelectItem>
                          <SelectItem value="STUDENT" className="text-xs">
                            Student
                          </SelectItem>
                          <SelectItem value="STAFF" className="text-xs">
                            Staff
                          </SelectItem>
                          <SelectItem value="MEMBER" className="text-xs">
                            Member
                          </SelectItem>
                        </SelectContent>
                      </Select>

                      <Select value={deptFilter} onValueChange={setDeptFilter}>
                        <SelectTrigger className="h-9 w-[180px] text-xs bg-white border-slate-200">
                          <SelectValue placeholder="Filter Department" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ALL" className="text-xs">
                            All Departments
                          </SelectItem>
                          {departments.map((dept) => (
                            <SelectItem key={dept} value={dept} className="text-xs">
                              {dept}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </CardContent>
                </Card>

                {/* High-Density People Table with Inline Alias Badges (PRD 5.3.2) */}
                <Card className="bg-white border-slate-200 shadow-xs overflow-hidden">
                  <CardContent className="p-0">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-slate-50/80">
                          <TableHead className="text-[11px] font-semibold">
                            User &amp; Primary Email
                          </TableHead>
                          <TableHead className="text-[11px] font-semibold">
                            Role &amp; Department
                          </TableHead>
                          <TableHead className="text-[11px] font-semibold">
                            Active 1-to-1 Aliases (Send-As &amp; Receive)
                          </TableHead>
                          <TableHead className="text-[11px] font-semibold">
                            Quota Usage
                          </TableHead>
                          <TableHead className="text-[11px] font-semibold text-right">
                            Actions
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredMailboxes.map((mb) => {
                          const mbAliases = orgEmailAliases.filter(
                            (a) => a.mailbox_id === mb.id
                          );
                          const dom = orgDomains.find((d) => d.id === mb.domain_id);
                          const isCatchAll = dom?.catch_all_mailbox_id === mb.id;
                          const usedMb = (mb.used_bytes / (1024 * 1024)).toFixed(0);
                          const quotaMb = (mb.quota_bytes / (1024 * 1024)).toFixed(0);

                          return (
                            <TableRow key={mb.id} className="text-xs">
                              <TableCell>
                                <div className="space-y-0.5">
                                  <div className="font-bold text-slate-900 flex items-center gap-2">
                                    <span>{mb.display_name}</span>
                                    {!mb.is_active && (
                                      <Badge
                                        variant="destructive"
                                        className="text-[9px] px-1.5 py-0"
                                      >
                                        Suspended
                                      </Badge>
                                    )}
                                  </div>
                                  <div className="font-mono text-[11px] text-slate-500">
                                    {mb.primary_email}
                                  </div>
                                </div>
                              </TableCell>

                              <TableCell>
                                <div className="space-y-1">
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] font-mono bg-slate-50 text-slate-800 border-slate-200"
                                  >
                                    {mb.role}
                                  </Badge>
                                  <div className="text-[11px] text-slate-500">
                                    {mb.department_group}
                                  </div>
                                </div>
                              </TableCell>

                              {/* Inline Alias Badges + Quick "+ Add Alias" Button */}
                              <TableCell>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {mbAliases.length > 0 && (
                                    <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">
                                      +{mbAliases.length} alias
                                      {mbAliases.length > 1 ? 'es' : ''}:{' '}
                                      {mbAliases
                                        .map((a) => `${a.alias_email.split('@')[0]}@`)
                                        .join(', ')}
                                    </span>
                                  )}
                                  {isCatchAll && dom && (
                                    <span className="text-[10px] font-mono font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                                      Catch-All @{dom.domain_name}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleOpenQuickAddAlias(mb.id)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-dashed border-slate-300 hover:border-slate-900 text-[10px] font-semibold text-slate-600 hover:text-slate-900 transition-colors"
                                  >
                                    <Plus className="w-2.5 h-2.5" />
                                    <span>Add Alias</span>
                                  </button>
                                </div>
                              </TableCell>

                              <TableCell>
                                <div className="font-mono text-[11px] text-slate-600">
                                  {usedMb} MB / {quotaMb} MB
                                </div>
                              </TableCell>

                              <TableCell className="text-right">
                                <div className="inline-flex items-center gap-2">
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                      setActiveMailboxId(mb.id);
                                      if (onSwitchToWebmail) onSwitchToWebmail();
                                    }}
                                    className="h-7 px-2.5 text-[11px] bg-white border-slate-200"
                                  >
                                    Open Inbox
                                  </Button>
                                  <Switch
                                    checked={mb.is_active}
                                    onCheckedChange={() => toggleMailboxActive(mb.id)}
                                    title="Toggle JMAP/SMTP Auth Active"
                                  />
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </div>
            )}

            {/* ================================================================
                TAB 3: ALIASES & GROUP LISTS HUB (PRD 5.3.3)
               ================================================================ */}
            {activeTab === 'aliases' && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="text-2xl sm:text-3xl font-headline font-bold text-slate-900">
                      Aliases &amp; Group Mailing Lists Hub
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-500 mt-1">
                      Unified control plane for 1-to-1 User Aliases (with JMAP Send-As Identity
                      provisioning) and 1-to-Many Department Distribution Lists.
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <Button
                      variant="outline"
                      onClick={() => handleOpenQuickAddAlias()}
                      className="h-10 px-4 bg-white border-slate-200 text-slate-800 font-semibold text-xs gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New 1-to-1 Alias</span>
                    </Button>
                    <Button
                      onClick={() => setIsCreateGroupOpen(true)}
                      className="h-10 px-5 bg-slate-900 hover:bg-black text-white font-bold text-xs gap-1.5"
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>Create Group List (1-to-Many)</span>
                    </Button>
                  </div>
                </div>

                <Tabs defaultValue="individual" className="space-y-4">
                  <TabsList className="bg-slate-200/70 p-1 rounded-lg">
                    <TabsTrigger
                      value="individual"
                      className="text-xs font-semibold data-[state=active]:bg-white data-[state=active]:text-slate-900"
                    >
                      Sub-tab 1: Individual Aliases (1-to-1) · {orgEmailAliases.length}
                    </TabsTrigger>
                    <TabsTrigger
                      value="groups"
                      className="text-xs font-semibold data-[state=active]:bg-white data-[state=active]:text-slate-900"
                    >
                      Sub-tab 2: Group Mailing Lists (1-to-Many) · {orgGroupAliases.length}
                    </TabsTrigger>
                    <TabsTrigger
                      value="stalwart"
                      className="text-xs font-semibold data-[state=active]:bg-white data-[state=active]:text-slate-900"
                    >
                      Stalwart Principal JSON Inspector
                    </TabsTrigger>
                  </TabsList>

                  {/* SUB-TAB 1: INDIVIDUAL ALIASES (1-to-1) */}
                  <TabsContent value="individual" className="space-y-4">
                    <Card className="bg-white border-slate-200 shadow-xs">
                      <CardContent className="p-4 flex items-center justify-between gap-3">
                        <div className="relative flex-1">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <Input
                            value={aliasSearch}
                            onChange={(e) => setAliasSearch(e.target.value)}
                            placeholder="Search aliases by address, sender display name, or target mailbox..."
                            className="h-9 pl-8 text-xs bg-slate-50/70 border-slate-200"
                          />
                        </div>
                      </CardContent>
                    </Card>

                    <Card className="bg-white border-slate-200 shadow-xs overflow-hidden">
                      <CardContent className="p-0">
                        <Table>
                          <TableHeader>
                            <TableRow className="bg-slate-50/80">
                              <TableHead className="text-[11px] font-semibold">
                                Alias Address
                              </TableHead>
                              <TableHead className="text-[11px] font-semibold">
                                Route
                              </TableHead>
                              <TableHead className="text-[11px] font-semibold">
                                Target Primary Mailbox
                              </TableHead>
                              <TableHead className="text-[11px] font-semibold">
                                Custom JMAP Display Name
                              </TableHead>
                              <TableHead className="text-[11px] font-semibold">
                                Send-As Enabled (JMAP Identity)
                              </TableHead>
                              <TableHead className="text-[11px] font-semibold text-right">
                                Delete
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {filteredIndividualAliases.map((alias) => {
                              const targetMb = orgMailboxes.find(
                                (m) => m.id === alias.mailbox_id
                              );
                              return (
                                <TableRow key={alias.id} className="text-xs">
                                  <TableCell className="font-mono font-semibold text-blue-700">
                                    {alias.alias_email}
                                  </TableCell>
                                  <TableCell>
                                    <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                                  </TableCell>
                                  <TableCell>
                                    {targetMb ? (
                                      <div>
                                        <span className="font-semibold text-slate-900">
                                          {targetMb.display_name}
                                        </span>
                                        <div className="font-mono text-[11px] text-slate-500">
                                          {targetMb.primary_email}
                                        </div>
                                      </div>
                                    ) : (
                                      <span className="text-slate-400">Unlinked</span>
                                    )}
                                  </TableCell>
                                  <TableCell className="font-medium text-slate-800">
                                    &ldquo;{alias.display_name}&rdquo;
                                  </TableCell>
                                  <TableCell>
                                    <div className="flex items-center gap-2">
                                      <Switch
                                        checked={alias.can_send_as}
                                        onCheckedChange={() =>
                                          toggleAliasSendAs(alias.id)
                                        }
                                      />
                                      <span className="text-[11px] text-slate-600">
                                        {alias.can_send_as
                                          ? 'Active in Compose From:'
                                          : 'Receive-Only'}
                                      </span>
                                    </div>
                                  </TableCell>
                                  <TableCell className="text-right">
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      aria-label={`Delete alias ${alias.alias_email}`}
                                      onClick={() => {
                                        deleteEmailAlias(alias.id);
                                        toast({
                                          title: 'Alias Removed from Stalwart Principal',
                                          description: `Deleted ${alias.alias_email}`,
                                        });
                                      }}
                                      className="h-7 w-7 text-slate-400 hover:text-red-600"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </Button>
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </CardContent>
                    </Card>
                  </TabsContent>

                  {/* SUB-TAB 2: GROUP MAILING LISTS (1-to-Many) */}
                  <TabsContent value="groups" className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {orgGroupAliases.map((grp) => (
                        <Card
                          key={grp.id}
                          className="bg-white border-slate-200 shadow-xs flex flex-col justify-between"
                        >
                          <CardContent className="p-5 space-y-4">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="flex items-center gap-2">
                                  <h3 className="font-headline font-bold text-sm text-slate-900">
                                    {grp.name}
                                  </h3>
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] font-mono bg-emerald-50 text-emerald-700 border-emerald-200"
                                  >
                                    1-to-Many List
                                  </Badge>
                                </div>
                                <p className="font-mono text-xs text-emerald-700 font-semibold mt-0.5">
                                  {grp.group_email}
                                </p>
                              </div>
                              <div className="flex items-center gap-1">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    setEditingGroup(grp);
                                    setEditGroupMembersText(
                                      grp.member_emails.join('\n')
                                    );
                                  }}
                                  className="h-7 px-2.5 text-[11px] border-slate-200"
                                >
                                  Manage Members ({grp.member_emails.length})
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Delete group ${grp.group_email}`}
                                  onClick={() => deleteGroupAlias(grp.id)}
                                  className="h-7 w-7 text-slate-400 hover:text-red-600"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                                Fan-Out Recipient Mailboxes ({grp.member_emails.length})
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {grp.member_emails.map((mem) => (
                                  <span
                                    key={mem}
                                    className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200"
                                  >
                                    {mem}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  </TabsContent>

                  {/* SUB-TAB 3: STALWART PRINCIPAL API LIVE JSON INSPECTOR */}
                  <TabsContent value="stalwart">
                    <Card className="bg-slate-900 text-slate-100 border-slate-800 shadow-md">
                      <CardHeader className="pb-3 border-b border-slate-800">
                        <CardTitle className="font-headline text-sm font-bold text-white flex items-center gap-2">
                          <Terminal className="w-4 h-4 text-emerald-400" />
                          <span>
                            Live Stalwart Principal Directory State (PRD Section 4.1)
                          </span>
                        </CardTitle>
                        <p className="text-xs text-slate-400">
                          Notice how every individual user principal places{' '}
                          <code className="text-emerald-300">primary_email</code> at index 0 of{' '}
                          <code className="text-emerald-300">emails</code>, followed by 1-to-1
                          aliases and optional <code className="text-emerald-300">@domain</code>{' '}
                          catch-all.
                        </p>
                      </CardHeader>
                      <CardContent className="p-4">
                        <pre className="text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-[420px] custom-scrollbar">
                          {JSON.stringify(
                            {
                              individuals: orgMailboxes.map((mb) => {
                                const dom = orgDomains.find(
                                  (d) => d.id === mb.domain_id
                                );
                                return {
                                  endpoint: `PATCH /api/principal/${mb.primary_email}`,
                                  type: 'individual',
                                  name: mb.primary_email,
                                  emails:
                                    StalwartAdminService.buildPrincipalEmailsArray(
                                      mb,
                                      orgEmailAliases,
                                      dom
                                    ),
                                };
                              }),
                              lists: orgGroupAliases.map((g) => ({
                                endpoint: 'POST /api/principal',
                                type: 'list',
                                name: g.group_email,
                                description: g.name,
                                emails: [g.group_email],
                                members: g.member_emails,
                              })),
                            },
                            null,
                            2
                          )}
                        </pre>
                      </CardContent>
                    </Card>
                  </TabsContent>
                </Tabs>
              </div>
            )}

            {/* ================================================================
                TAB 4: OUTBOUND QUOTA, 21-DAY RETENTION & DELIVERY HEALTH (PRD 5.3.4)
               ================================================================ */}
            {activeTab === 'health' && (
              <div className="space-y-6">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-headline font-bold text-slate-900">
                    Outbound Quota, 21-Day Retention &amp; AWS SES Health
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-500 mt-1">
                    Zero-billing organization policy governance: Redis atomic daily/monthly
                    outbound rate-limiting, AWS SNS bounce protection, and the nightly 21-Day
                    Ephemeral JMAP Purge Engine.
                  </p>
                </div>

                {/* Top 3 Metric Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Card 1: Monthly Outbound Quota */}
                  <Card className="bg-white border-slate-200 shadow-xs">
                    <CardContent className="p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-500">
                          30-Day Outbound Quota (Redis)
                        </span>
                        <Badge
                          variant="outline"
                          className="font-mono text-[10px] bg-slate-50 border-slate-200"
                        >
                          org:{activeOrg.id}:monthly_sent
                        </Badge>
                      </div>
                      <div className="flex items-baseline justify-between">
                        <span className="text-2xl font-headline font-bold text-slate-900">
                          {activeOrg.monthly_sent_count.toLocaleString()}
                        </span>
                        <span className="text-xs font-mono text-slate-500">
                          / {activeOrg.monthly_outbound_limit.toLocaleString()} emails
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-slate-900 rounded-full transition-all"
                          style={{ width: `${Math.max(4, monthlyPercent)}%` }}
                        />
                      </div>
                    </CardContent>
                  </Card>

                  {/* Card 2: Daily Outbound Quota */}
                  <Card className="bg-white border-slate-200 shadow-xs">
                    <CardContent className="p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-500">
                          24-Hour Outbound Quota (Redis)
                        </span>
                        <Badge
                          variant="outline"
                          className="font-mono text-[10px] bg-slate-50 border-slate-200"
                        >
                          org:{activeOrg.id}:daily_sent
                        </Badge>
                      </div>
                      <div className="flex items-baseline justify-between">
                        <span className="text-2xl font-headline font-bold text-slate-900">
                          {activeOrg.daily_sent_count}
                        </span>
                        <span className="text-xs font-mono text-slate-500">
                          / {activeOrg.daily_outbound_limit} emails/day
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-600 rounded-full transition-all"
                          style={{ width: `${Math.max(4, dailyPercent)}%` }}
                        />
                      </div>
                    </CardContent>
                  </Card>

                  {/* Card 3: AWS SES v2 Bounce Rate & Auto-Pause Guard */}
                  <Card className="bg-white border-slate-200 shadow-xs">
                    <CardContent className="p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-500">
                          AWS SES v2 Bounce Rate
                        </span>
                        <Badge
                          variant="outline"
                          className={cn(
                            'text-[10px] font-semibold',
                            activeOrg.ses_bounce_rate > 5.0
                              ? 'bg-red-50 text-red-700 border-red-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          )}
                        >
                          {activeOrg.status}
                        </Badge>
                      </div>
                      <div className="flex items-baseline justify-between">
                        <span
                          className={cn(
                            'text-2xl font-headline font-bold',
                            activeOrg.ses_bounce_rate > 5.0
                              ? 'text-red-600'
                              : 'text-slate-900'
                          )}
                        >
                          {activeOrg.ses_bounce_rate}%
                        </span>
                        <span className="text-xs text-slate-500">
                          Auto-pause threshold: &gt; 5.0%
                        </span>
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const res = simulateSesBounceWebhook(6.25);
                            toast({
                              title: 'AWS SNS Bounce Spike Simulated (6.25%)',
                              description: res.reason,
                              variant: 'destructive',
                            });
                          }}
                          className="h-7 px-2.5 text-[10px] border-slate-200 bg-white hover:bg-red-50 hover:text-red-700"
                        >
                          Simulate &gt;5% Bounce
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            simulateSesBounceWebhook(0.75);
                            toast({
                              title: 'AWS SES Reputation Restored (0.75%)',
                              description: 'Organization outbound status returned to ACTIVE.',
                            });
                          }}
                          className="h-7 px-2.5 text-[10px] border-slate-200 bg-white"
                        >
                          Restore Healthy (0.75%)
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                </div>

                {/* 21-Day Ephemeral Storage Purge Engine Control Card (PRD Section 4.3) */}
                <Card className="bg-white border-slate-200 shadow-xs">
                  <CardContent className="p-6 space-y-4">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Clock className="w-4 h-4 text-slate-900" />
                          <h3 className="font-headline font-bold text-base text-slate-900">
                            21-Day Ephemeral Storage Retention Engine (Nightly 02:00 UTC Worker)
                          </h3>
                        </div>
                        <p className="text-xs text-slate-500 max-w-2xl">
                          Organizations on <code className="font-mono">EPHEMERAL_21D</code> have
                          unstarred emails older than 21 days purged nightly via Stalwart JMAP{' '}
                          <code className="font-mono">Email/query</code> +{' '}
                          <code className="font-mono">Email/set #destroy</code>. Starred emails (
                          <code className="font-mono">isFlagged: true</code>) are preserved.
                        </p>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <Select
                          value={activeOrg.retention_policy}
                          onValueChange={(val) => {
                            updateOrgPolicy(activeOrg.id, {
                              retention_policy: val as 'EPHEMERAL_21D' | 'PERMANENT',
                            });
                            toast({
                              title: 'Organization Retention Policy Updated',
                              description: `Set ${activeOrg.name} to ${val}`,
                            });
                          }}
                        >
                          <SelectTrigger className="h-9 w-[195px] text-xs font-semibold bg-slate-50 border-slate-200">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="EPHEMERAL_21D" className="text-xs">
                              EPHEMERAL_21D (21-Day Purge)
                            </SelectItem>
                            <SelectItem value="PERMANENT" className="text-xs">
                              PERMANENT (Bypass Purge)
                            </SelectItem>
                          </SelectContent>
                        </Select>

                        <Button
                          onClick={() => {
                            const report = triggerEphemeralPurgeNow(true);
                            toast({
                              title: `21-Day Ephemeral Purge Executed`,
                              description: `Destroyed ${report.messages_purged} expired unstarred email(s), preserved ${report.starred_preserved} starred email(s), reclaimed ${(report.bytes_reclaimed_r2 / 1024).toFixed(0)} KB in Cloudflare R2.`,
                            });
                          }}
                          className="h-9 px-4 bg-slate-900 hover:bg-black text-white font-bold text-xs gap-1.5"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>Run 21-Day Purge Worker Now</span>
                        </Button>
                      </div>
                    </div>

                    {/* Latest Purge Execution Report & JMAP Batch Payload */}
                    {purgeReports[0] && (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
                        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                          <div className="flex items-center justify-between font-bold text-slate-900">
                            <span>Latest Purge Execution Summary</span>
                            <span className="font-mono text-[10px] text-slate-500">
                              Cutoff: {purgeReports[0].cutoff_iso.slice(0, 10)}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-2 pt-1">
                            <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                              <div className="text-[10px] text-slate-500">Purged (&gt;21d)</div>
                              <div className="text-lg font-headline font-bold text-slate-900">
                                {purgeReports[0].messages_purged}
                              </div>
                            </div>
                            <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                              <div className="text-[10px] text-slate-500">Starred Saved</div>
                              <div className="text-lg font-headline font-bold text-emerald-700">
                                {purgeReports[0].starred_preserved}
                              </div>
                            </div>
                            <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                              <div className="text-[10px] text-slate-500">R2 Reclaimed</div>
                              <div className="text-lg font-headline font-bold text-blue-700">
                                {(purgeReports[0].bytes_reclaimed_r2 / (1024 * 1024)).toFixed(2)} MB
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="p-3.5 rounded-xl bg-slate-900 text-emerald-300 font-mono text-[10px] overflow-x-auto">
                          <div className="text-slate-400 mb-1">
                            // JMAP Batch Request (PRD Section 4.3)
                          </div>
                          <pre>
                            {JSON.stringify(
                              EphemeralPurgeEngine.buildJmapPurgePayload(
                                'ACCOUNT_ID',
                                purgeReports[0].cutoff_iso,
                                true
                              ),
                              null,
                              2
                            )}
                          </pre>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Recent AWS SES v2 Outbound Delivery Logs & Stalwart Sync Logs */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <Card className="bg-white border-slate-200 shadow-xs overflow-hidden">
                    <CardHeader className="px-5 py-3.5 bg-slate-50 border-b border-slate-200">
                      <CardTitle className="font-headline text-sm font-bold text-slate-900">
                        AWS SES v2 Outbound Relay Logs
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-0 max-h-[320px] overflow-y-auto divide-y divide-slate-100">
                      {deliveryLogs.map((log) => (
                        <div key={log.id} className="p-3.5 space-y-1 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-slate-900">
                              From: {log.from_email}{' '}
                              {log.used_alias && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200">
                                  Send-As Alias
                                </span>
                              )}
                            </span>
                            <Badge
                              variant="outline"
                              className={cn(
                                'text-[10px] font-mono',
                                log.status === 'DELIVERED_SES'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-red-50 text-red-700 border-red-200'
                              )}
                            >
                              {log.status}
                            </Badge>
                          </div>
                          <div className="text-slate-700 font-medium truncate">
                            To: {log.to_emails.join(', ')} — {log.subject}
                          </div>
                          <div className="font-mono text-[10px] text-slate-400 truncate">
                            {log.smtp_response}
                          </div>
                        </div>
                      ))}
                    </CardContent>
                  </Card>

                  <Card className="bg-white border-slate-200 shadow-xs overflow-hidden">
                    <CardHeader className="px-5 py-3.5 bg-slate-50 border-b border-slate-200">
                      <CardTitle className="font-headline text-sm font-bold text-slate-900">
                        Stalwart Principal &amp; JMAP Sync Audit Trail
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-0 max-h-[320px] overflow-y-auto divide-y divide-slate-100">
                      {stalwartSyncLogs.map((s) => (
                        <div key={s.id} className="p-3.5 space-y-1 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-bold text-slate-900">
                              {s.method} {s.endpoint}
                            </span>
                            <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                              HTTP {s.status_code}
                            </span>
                          </div>
                          <p className="text-slate-600">{s.summary}</p>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* ====================================================================
          MODALS FOR DOMAIN, MAILBOX, QUICK ALIAS, CSV IMPORT & GROUP LISTS
         ==================================================================== */}

      {/* 1. Add Custom Domain Modal */}
      <Dialog open={isAddDomainOpen} onOpenChange={setIsAddDomainOpen}>
        <DialogContent className="max-w-md bg-white border-slate-200">
          <DialogHeader>
            <DialogTitle className="font-headline font-bold">
              Add Custom Organization Domain
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Registers the domain in the Control Plane and calls AWS SES v2{' '}
              <code className="font-mono">CreateEmailIdentity</code> to provision 3 DKIM CNAME
              tokens.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Domain Name</Label>
              <Input
                value={newDomainName}
                onChange={(e) => setNewDomainName(e.target.value)}
                placeholder="e.g. research.apex.edu.np"
                className="h-9 text-xs font-mono"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsAddDomainOpen(false)}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleAddDomain}
              className="bg-slate-900 hover:bg-black text-white font-bold text-xs"
            >
              Register Domain
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 2. Create Mailbox + Initial Aliases Modal */}
      <Dialog open={isCreateMailboxOpen} onOpenChange={setIsCreateMailboxOpen}>
        <DialogContent className="max-w-lg bg-white border-slate-200">
          <DialogHeader>
            <DialogTitle className="font-headline font-bold">
              Provision Primary Mailbox &amp; Aliases
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Creates a new user principal in Stalwart (<code className="font-mono">POST /api/principal</code>)
              with their primary address at index 0 and optional 1-to-1 aliases.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Full Display Name</Label>
                <Input
                  value={mbDisplayName}
                  onChange={(e) => setMbDisplayName(e.target.value)}
                  placeholder="e.g. Dr. Kiran Basnet"
                  className="h-9 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">
                  Primary Email (@{selectedDomain?.domain_name})
                </Label>
                <Input
                  value={mbPrimaryPrefix}
                  onChange={(e) => setMbPrimaryPrefix(e.target.value)}
                  placeholder="kiran.basnet"
                  className="h-9 text-xs font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Role</Label>
                <Select
                  value={mbRole}
                  onValueChange={(v) => setMbRole(v as MailboxRole)}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ORG_ADMIN" className="text-xs">
                      ORG_ADMIN
                    </SelectItem>
                    <SelectItem value="TEACHER" className="text-xs">
                      TEACHER
                    </SelectItem>
                    <SelectItem value="STUDENT" className="text-xs">
                      STUDENT
                    </SelectItem>
                    <SelectItem value="STAFF" className="text-xs">
                      STAFF
                    </SelectItem>
                    <SelectItem value="MEMBER" className="text-xs">
                      MEMBER
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Department / Class</Label>
                <Input
                  value={mbDept}
                  onChange={(e) => setMbDept(e.target.value)}
                  placeholder="e.g. Computer Science"
                  className="h-9 text-xs"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">
                Initial 1-to-1 Aliases (comma-separated, optional)
              </Label>
              <Input
                value={mbInitialAliases}
                onChange={(e) => setMbInitialAliases(e.target.value)}
                placeholder="dean.research@apex.edu.np, robotics@apex.edu.np"
                className="h-9 text-xs font-mono"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsCreateMailboxOpen(false)}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleCreateMailbox}
              className="bg-slate-900 hover:bg-black text-white font-bold text-xs"
            >
              Provision Mailbox
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 3. Quick Add 1-to-1 Alias Modal */}
      <Dialog open={isAddAliasOpen} onOpenChange={setIsAddAliasOpen}>
        <DialogContent className="max-w-md bg-white border-slate-200">
          <DialogHeader>
            <DialogTitle className="font-headline font-bold">
              Attach 1-to-1 Email Alias &amp; Send-As Identity
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Appends the alias to the target mailbox&apos;s <code className="font-mono">emails</code>{' '}
              array in Stalwart and exposes it as a JMAP <code className="font-mono">Identity</code>.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Target Primary Mailbox</Label>
              <Select
                value={aliasTargetMailboxId}
                onValueChange={setAliasTargetMailboxId}
              >
                <SelectTrigger className="h-9 text-xs font-mono">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {orgMailboxes.map((mb) => (
                    <SelectItem key={mb.id} value={mb.id} className="text-xs font-mono">
                      {mb.primary_email} ({mb.display_name})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Alias Email Address</Label>
              <Input
                value={newAliasAddress}
                onChange={(e) => setNewAliasAddress(e.target.value)}
                placeholder="director@apex.edu.np"
                className="h-9 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">
                Custom Sender Display Name (JMAP Identity Name)
              </Label>
              <Input
                value={newAliasDisplayName}
                onChange={(e) => setNewAliasDisplayName(e.target.value)}
                placeholder="Office of the Director"
                className="h-9 text-xs"
              />
            </div>
            <div className="flex items-center justify-between pt-1">
              <Label className="text-xs font-semibold">
                Enable Outbound &ldquo;Send-As&rdquo; in Webmail Compose
              </Label>
              <Switch
                checked={newAliasCanSendAs}
                onCheckedChange={setNewAliasCanSendAs}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsAddAliasOpen(false)}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmAddAlias}
              className="bg-slate-900 hover:bg-black text-white font-bold text-xs"
            >
              Attach Alias
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 4. Bulk CSV Import Modal (PRD 5.3.2) */}
      <Dialog open={isCsvModalOpen} onOpenChange={setIsCsvModalOpen}>
        <DialogContent className="max-w-2xl bg-white border-slate-200">
          <DialogHeader>
            <DialogTitle className="font-headline font-bold">
              Bulk CSV User &amp; Multi-Alias Import
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Import primary mailboxes and their comma-separated 1-to-1 aliases in a single pass.
              Format:{' '}
              <code className="font-mono text-slate-800">
                name, primary_email, role, department, &quot;alias1,alias2&quot;, temp_password
              </code>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Textarea
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              rows={7}
              className="font-mono text-xs bg-slate-50 border-slate-200"
            />
          </div>
          <DialogFooter className="flex items-center justify-between">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCsvText(SAMPLE_CSV_CONTENT)}
              className="text-xs"
            >
              Reset Sample CSV
            </Button>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsCsvModalOpen(false)}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleRunCsvImport}
                className="bg-slate-900 hover:bg-black text-white font-bold text-xs"
              >
                Import Mailboxes &amp; Aliases
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 5. Create 1-to-Many Group Mailing List Modal */}
      <Dialog open={isCreateGroupOpen} onOpenChange={setIsCreateGroupOpen}>
        <DialogContent className="max-w-md bg-white border-slate-200">
          <DialogHeader>
            <DialogTitle className="font-headline font-bold">
              Create 1-to-Many Group Distribution List
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Provisions a <code className="font-mono">&quot;type&quot;: &quot;list&quot;</code>{' '}
              principal in Stalwart that fans out incoming messages to all member mailboxes.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Group Display Name</Label>
              <Input
                value={grpName}
                onChange={(e) => setGrpName(e.target.value)}
                placeholder="e.g. Science & Robotics Committee"
                className="h-9 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">
                Group Address (@{selectedDomain?.domain_name})
              </Label>
              <Input
                value={grpEmailPrefix}
                onChange={(e) => setGrpEmailPrefix(e.target.value)}
                placeholder="robotics-committee@apex.edu.np"
                className="h-9 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">
                Member Mailbox Emails (one per line or comma-separated)
              </Label>
              <Textarea
                value={grpMembersText}
                onChange={(e) => setGrpMembersText(e.target.value)}
                rows={4}
                placeholder={`shivam@apex.edu.np\nrahul@apex.edu.np\naayush.kc@apex.edu.np`}
                className="font-mono text-xs"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsCreateGroupOpen(false)}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleCreateGroupList}
              className="bg-slate-900 hover:bg-black text-white font-bold text-xs"
            >
              Create Group List
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 6. Edit Group Members Modal */}
      <Dialog
        open={Boolean(editingGroup)}
        onOpenChange={(open) => !open && setEditingGroup(null)}
      >
        <DialogContent className="max-w-md bg-white border-slate-200">
          <DialogHeader>
            <DialogTitle className="font-headline font-bold">
              Edit Group Members: {editingGroup?.group_email}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Add or remove member mailboxes in bulk. Synced immediately to Stalwart via{' '}
              <code className="font-mono">PATCH /api/principal</code>.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Textarea
              value={editGroupMembersText}
              onChange={(e) => setEditGroupMembersText(e.target.value)}
              rows={6}
              className="font-mono text-xs"
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEditingGroup(null)}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleSaveGroupMembers}
              className="bg-slate-900 hover:bg-black text-white font-bold text-xs"
            >
              Save Members
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

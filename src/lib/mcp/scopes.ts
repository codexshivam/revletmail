export const scopes = ['mail:read', 'mail:draft', 'mail:directory', 'mail:shared', 'mail:write', 'mail:send'] as const;
export type Scope = typeof scopes[number];
export const defaults: Scope[] = ['mail:read', 'mail:draft', 'mail:directory'];
export const labels: Record<Scope, string> = {
  'mail:read': 'Read messages and attachments',
  'mail:draft': 'Create drafts',
  'mail:directory': 'Search the directory',
  'mail:shared': 'Access delegated shared inboxes',
  'mail:write': 'Move and flag messages',
  'mail:send': 'Send and schedule email',
};

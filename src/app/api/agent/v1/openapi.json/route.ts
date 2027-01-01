export const dynamic = 'force-static';

const errorRef = {
  description: 'Error response',
  content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
};

const spec = {
  openapi: '3.1.0',
  info: {
    title: 'Revlet Agent Mail API',
    version: '1.0.0',
    description:
      'Programmatic email inboxes, threaded messaging, attachments, drafts, signed webhooks, and real-time SSE streaming for autonomous assistants.',
  },
  servers: [{ url: 'https://mail.revlet.me/api/agent/v1' }],
  security: [{ bearerAuth: [] }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'rv_ag_<43 chars>',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        properties: {
          ok: { type: 'boolean', const: false },
          error: { type: 'string' },
          code: { type: 'string' },
        },
        required: ['ok', 'error'],
      },
      Inbox: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          agentId: { type: 'string' },
          podId: { type: ['string', 'null'] },
          primaryEmail: { type: 'string', format: 'email' },
          displayName: { type: 'string' },
          status: { type: 'string', enum: ['active', 'suspended', 'deleted'] },
          ttlExpiresAt: { type: ['integer', 'null'] },
          stalwartAccountId: { type: ['string', 'null'] },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      CreateInboxRequest: {
        type: 'object',
        required: ['emailPrefix'],
        properties: {
          emailPrefix: { type: 'string', maxLength: 64 },
          displayName: { type: 'string', maxLength: 120 },
          ttlDays: { type: ['integer', 'null'], minimum: 1, maximum: 365 },
          useSandbox: { type: 'boolean' },
          podId: { type: ['string', 'null'] },
        },
      },
      AttachmentRef: {
        type: 'object',
        required: ['blobId', 'name', 'type'],
        properties: {
          blobId: { type: 'string' },
          name: { type: 'string' },
          type: { type: 'string' },
          size: { type: 'integer' },
          verificationToken: { type: 'string', description: 'Signed ownership token returned by POST /attachments; include when sending.' },
        },
      },
      SendEmailRequest: {
        type: 'object',
        required: ['to', 'subject', 'bodyText'],
        properties: {
          to: { type: 'array', items: { type: 'string', format: 'email' }, minItems: 1, maxItems: 50 },
          cc: { type: 'array', items: { type: 'string', format: 'email' } },
          bcc: { type: 'array', items: { type: 'string', format: 'email' } },
          subject: { type: 'string', maxLength: 500 },
          bodyText: { type: 'string', maxLength: 64000 },
          bodyHtml: { type: 'string', maxLength: 128000 },
          replyToId: { type: 'string' },
          submissionId: { type: 'string' },
          attachments: { type: 'array', items: { $ref: '#/components/schemas/AttachmentRef' }, maxItems: 10 },
        },
      },
      UpdateMessageRequest: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['read', 'unread', 'star', 'unstar', 'archive', 'move'] },
          folder: { type: 'string', enum: ['inbox', 'archive', 'spam', 'trash'] },
          addLabels: { type: 'array', items: { type: 'string' } },
          removeLabels: { type: 'array', items: { type: 'string' } },
        },
      },
      Webhook: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          url: { type: 'string', format: 'uri' },
          events: { type: 'array', items: { type: 'string' } },
          secretPrefix: { type: 'string' },
          enabled: { type: 'boolean' },
          failureCount: { type: 'integer' },
        },
      },
      CreateWebhookRequest: {
        type: 'object',
        required: ['url', 'events'],
        properties: {
          url: { type: 'string', format: 'uri' },
          events: {
            type: 'array',
            items: {
              type: 'string',
              enum: ['email.received', 'email.sent', 'email.drafted', 'inbox.created', 'inbox.retired', 'policy.blocked'],
            },
          },
        },
      },
    },
  },
  paths: {
    '/inboxes': {
      get: {
        summary: 'List active agent inboxes',
        responses: {
          '200': { description: 'Active inboxes', content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' }, inboxes: { type: 'array', items: { $ref: '#/components/schemas/Inbox' } } } } } } },
          '401': errorRef,
        },
      },
      post: {
        summary: 'Create a new agent inbox',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateInboxRequest' } } } },
        responses: {
          '201': { description: 'Created inbox', content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' }, inbox: { $ref: '#/components/schemas/Inbox' } } } } } },
          '409': errorRef,
        },
      },
    },
    '/inboxes/{inboxId}': {
      delete: { summary: 'Retire an agent inbox', responses: { '200': { description: 'Retired' }, '404': errorRef } },
    },
    '/inboxes/{inboxId}/attachments': {
      post: {
        summary: 'Upload an attachment (multipart/form-data or raw binary up to 10 MiB)',
        responses: {
          '201': { description: 'Uploaded blob reference', content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' }, attachment: { $ref: '#/components/schemas/AttachmentRef' } } } } } },
          '413': errorRef,
        },
      },
    },
    '/inboxes/{inboxId}/messages': {
      get: { summary: 'Search and list messages (supports ?q=, ?limit=, ?offset=, ?extract=codes)', responses: { '200': { description: 'Message summaries' }, '401': errorRef } },
    },
    '/inboxes/{inboxId}/messages/{messageId}': {
      get: { summary: 'Read a single message with attachments metadata', responses: { '200': { description: 'Message detail' }, '404': errorRef } },
      patch: {
        summary: 'Mark read/unread, star/unstar, archive/move, or update labels',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/UpdateMessageRequest' } } } },
        responses: { '200': { description: 'Updated' }, '403': errorRef },
      },
    },
    '/inboxes/{inboxId}/messages/{messageId}/attachments/{blobId}': {
      get: { summary: 'Get attachment metadata, extracted text (?extractText=true), or raw download (?download=true)', responses: { '200': { description: 'Attachment metadata or binary' }, '404': errorRef, '422': errorRef } },
    },
    '/inboxes/{inboxId}/threads/{threadId}': {
      get: { summary: 'Read a full conversation thread', responses: { '200': { description: 'Thread messages' }, '404': errorRef } },
    },
    '/inboxes/{inboxId}/send': {
      post: {
        summary: 'Send text/HTML email with optional attachments or threaded reply (replyToId)',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/SendEmailRequest' } } } },
        responses: { '200': { description: 'Email sent' }, '403': errorRef, '429': errorRef },
      },
    },
    '/inboxes/{inboxId}/drafts': {
      get: { summary: 'List pending drafts', responses: { '200': { description: 'Draft list' } } },
      post: {
        summary: 'Save a draft (supports bodyHtml and replyToId)',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/SendEmailRequest' } } } },
        responses: { '201': { description: 'Draft created' } },
      },
    },
    '/inboxes/{inboxId}/drafts/{draftId}': {
      delete: { summary: 'Delete a draft', responses: { '200': { description: 'Draft deleted' }, '404': errorRef } },
    },
    '/inboxes/{inboxId}/drafts/{draftId}/send': {
      post: { summary: 'Send an existing draft', responses: { '200': { description: 'Draft sent' }, '403': errorRef, '429': errorRef } },
    },
    '/inboxes/{inboxId}/events': {
      get: { summary: 'Real-time Server-Sent Events stream (?extract=codes&sinceState=...&sinceId=...)', responses: { '200': { description: 'text/event-stream' } } },
    },
    '/webhooks': {
      get: { summary: 'List webhooks', responses: { '200': { description: 'Webhooks', content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' }, webhooks: { type: 'array', items: { $ref: '#/components/schemas/Webhook' } } } } } } } } },
      post: {
        summary: 'Create an HMAC-SHA256 signed HTTPS webhook',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateWebhookRequest' } } } },
        responses: { '201': { description: 'Created webhook with one-time signing secret' } },
      },
    },
    '/webhooks/{webhookId}': {
      delete: { summary: 'Delete a webhook', responses: { '200': { description: 'Webhook deleted' }, '404': errorRef } },
    },
    '/webhooks/polling': {
      get: { summary: 'Poll recent agent events by cursor (?cursor=0&limit=25) for firewalled environments', responses: { '200': { description: 'Events and nextCursor' } } },
    },
    '/pods': {
      get: { summary: 'List multi-tenant pods for isolating end-user assistants and inboxes', responses: { '200': { description: 'Pods' }, '401': errorRef } },
      post: { summary: 'Create a multi-tenant pod', responses: { '201': { description: 'Created pod' }, '409': errorRef } },
    },
    '/pods/{podId}': {
      delete: { summary: 'Delete an empty pod', responses: { '200': { description: 'Deleted' }, '409': errorRef } },
    },
  },
};

export function GET() {
  return Response.json(spec, {
    headers: { 'Cache-Control': 'public, max-age=300' },
  });
}

-- ============================================================================
-- REVLET MAIL — ZERO-BILLING CONTROL PLANE SCHEMA (PostgreSQL 16+)
-- Architecture: Stalwart Mail Server (JMAP + RocksDB + Cloudflare R2) + AWS SES v2
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. ENUM Types
DO $$ BEGIN
    CREATE TYPE org_retention_policy AS ENUM ('EPHEMERAL_21D', 'PERMANENT');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE org_status AS ENUM ('ACTIVE', 'OUTBOUND_PAUSED', 'SUSPENDED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE domain_status AS ENUM ('PENDING_DNS', 'ACTIVE', 'FAILED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE mailbox_role AS ENUM ('ORG_ADMIN', 'TEACHER', 'STUDENT', 'STAFF', 'MEMBER');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 2. organizations (3.1)
CREATE TABLE IF NOT EXISTS organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    retention_policy org_retention_policy NOT NULL DEFAULT 'EPHEMERAL_21D',
    monthly_outbound_limit INTEGER NOT NULL DEFAULT 1000,
    daily_outbound_limit INTEGER NOT NULL DEFAULT 100,
    monthly_sent_count INTEGER NOT NULL DEFAULT 0,
    storage_quota_bytes BIGINT NOT NULL DEFAULT 2147483648, -- 2 GB pooled default
    ses_bounce_rate FLOAT NOT NULL DEFAULT 0.0,
    status org_status NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. domains (3.2)
CREATE TABLE IF NOT EXISTS domains (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    domain_name VARCHAR(255) NOT NULL UNIQUE,
    catch_all_mailbox_id UUID NULL, -- FK added after mailboxes table creation
    mx_verified BOOLEAN NOT NULL DEFAULT FALSE,
    ses_dkim_tokens JSONB NOT NULL DEFAULT '[]'::jsonb,
    ses_verified BOOLEAN NOT NULL DEFAULT FALSE,
    spf_verified BOOLEAN NOT NULL DEFAULT FALSE,
    status domain_status NOT NULL DEFAULT 'PENDING_DNS',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. mailboxes (3.3 Primary Accounts)
CREATE TABLE IF NOT EXISTS mailboxes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    domain_id UUID NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
    primary_email VARCHAR(255) NOT NULL UNIQUE,
    display_name VARCHAR(255) NOT NULL,
    role mailbox_role NOT NULL DEFAULT 'MEMBER',
    department_group VARCHAR(100) NOT NULL DEFAULT 'General',
    quota_bytes BIGINT NOT NULL DEFAULT 536870912, -- 512 MB default
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Link catch_all_mailbox_id foreign key
DO $$ BEGIN
    ALTER TABLE domains
        ADD CONSTRAINT fk_domains_catch_all_mailbox
        FOREIGN KEY (catch_all_mailbox_id)
        REFERENCES mailboxes(id)
        ON DELETE SET NULL;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 5. email_aliases (3.4 1-to-1 User Aliases & Send-As Identities)
CREATE TABLE IF NOT EXISTS email_aliases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    domain_id UUID NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
    mailbox_id UUID NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
    alias_email VARCHAR(255) NOT NULL UNIQUE,
    display_name VARCHAR(255) NOT NULL,
    can_send_as BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. group_aliases (3.5 1-to-Many Department / Mailing Lists)
CREATE TABLE IF NOT EXISTS group_aliases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    domain_id UUID NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
    group_email VARCHAR(255) NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    member_emails JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for high-density directory & alias lookups
CREATE INDEX IF NOT EXISTS idx_domains_org_id ON domains(org_id);
CREATE INDEX IF NOT EXISTS idx_mailboxes_org_id ON mailboxes(org_id);
CREATE INDEX IF NOT EXISTS idx_mailboxes_role_dept ON mailboxes(org_id, role, department_group);
CREATE INDEX IF NOT EXISTS idx_email_aliases_mailbox_id ON email_aliases(mailbox_id);
CREATE INDEX IF NOT EXISTS idx_email_aliases_org_id ON email_aliases(org_id);
CREATE INDEX IF NOT EXISTS idx_group_aliases_org_id ON group_aliases(org_id);

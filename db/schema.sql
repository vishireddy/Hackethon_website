CREATE TABLE IF NOT EXISTS admins (
  id SERIAL PRIMARY KEY,
  username VARCHAR(120) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS participants (
  id SERIAL PRIMARY KEY,
  team_name VARCHAR(255) NOT NULL,
  team_leader_name VARCHAR(255) NOT NULL,
  participant_name VARCHAR(255) NULL,
  email_address VARCHAR(255) NOT NULL,
  mobile_number VARCHAR(20) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS problems (
  id SERIAL PRIMARY KEY,
  problem_code VARCHAR(20) NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  persona TEXT NULL,
  problem_statement TEXT NULL,
  solution_idea TEXT NULL,
  why_selected TEXT NULL,
  key_technologies TEXT NULL,
  team_limit INTEGER NULL,
  domain VARCHAR(120) NOT NULL,
  is_active SMALLINT NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_problems_domain ON problems (domain);
CREATE INDEX IF NOT EXISTS idx_problems_active ON problems (is_active);

CREATE TABLE IF NOT EXISTS problem_selections (
  id SERIAL PRIMARY KEY,
  participant_id INT NULL,
  problem_id INT NOT NULL,
  team_name VARCHAR(255) NOT NULL,
  team_leader_name VARCHAR(255) NOT NULL,
  email_address VARCHAR(255) NOT NULL,
  mobile_number VARCHAR(20) NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_problem_selections_participant
    FOREIGN KEY (participant_id) REFERENCES participants(id)
    ON DELETE SET NULL,
  CONSTRAINT fk_problem_selections_problem
    FOREIGN KEY (problem_id) REFERENCES problems(id)
    ON DELETE CASCADE,
  CONSTRAINT uq_problem_selections_participant UNIQUE (participant_id)
);

CREATE INDEX IF NOT EXISTS idx_problem_selections_problem ON problem_selections (problem_id);
CREATE INDEX IF NOT EXISTS idx_problem_selections_created ON problem_selections (created_at);

CREATE TABLE IF NOT EXISTS settings (
  setting_key VARCHAR(120) PRIMARY KEY,
  setting_value TEXT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS participant_pass_eligibility (
  participant_id INT PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE,
  shortlisted BOOLEAN NOT NULL DEFAULT FALSE,
  payment_verified BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by INT NULL REFERENCES admins(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS participant_passes (
  id SERIAL PRIMARY KEY,
  participant_id INT NOT NULL UNIQUE REFERENCES participants(id) ON DELETE CASCADE,
  pass_id VARCHAR(32) NOT NULL UNIQUE,
  qr_token VARCHAR(64) NOT NULL UNIQUE,
  status VARCHAR(16) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'active', 'revoked')),
  draft_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  published_data JSONB NULL,
  published_version INT NOT NULL DEFAULT 0,
  checked_in_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  published_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_participant_passes_status ON participant_passes (status);
CREATE INDEX IF NOT EXISTS idx_participant_passes_checkin ON participant_passes (checked_in_at);

CREATE TABLE IF NOT EXISTS admin_audit_log (
  id BIGSERIAL PRIMARY KEY,
  admin_id INT NULL REFERENCES admins(id) ON DELETE SET NULL,
  action VARCHAR(80) NOT NULL,
  participant_id INT NULL REFERENCES participants(id) ON DELETE SET NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_log_participant ON admin_audit_log (participant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS hackathon_archives (
  id BIGSERIAL PRIMARY KEY,
  event_name VARCHAR(255) NOT NULL,
  archived_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  participant_count INTEGER NOT NULL,
  problem_count INTEGER NOT NULL,
  selection_count INTEGER NOT NULL,
  pass_count INTEGER NOT NULL,
  snapshot JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_hackathon_archives_archived_at
  ON hackathon_archives (archived_at DESC);

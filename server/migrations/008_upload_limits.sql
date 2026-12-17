-- Photo storage limits. NULL means no limit.

-- Site-wide settings: a single row.
CREATE TABLE app_settings (
  id                          BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  -- Copied to each new account's upload_limit_bytes.
  default_upload_limit_bytes  BIGINT CHECK (default_upload_limit_bytes >= 0)
);
INSERT INTO app_settings DEFAULT VALUES;

-- Existing accounts start with no limit.
ALTER TABLE users ADD COLUMN upload_limit_bytes BIGINT CHECK (upload_limit_bytes >= 0);

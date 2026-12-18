
-- OMAS 002: Contact Directory, Meetings and External Task Assignment
-- Additive migration: existing OMAS tables and records are preserved.

-- 1. Contact directory: people who may not have OMAS login accounts.
CREATE TABLE IF NOT EXISTS contact_directory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL,
  designation text,
  department_id uuid REFERENCES departments(id) ON DELETE SET NULL,
  phone text,
  whatsapp_number text,
  email text,
  location text,
  notes text,
  linked_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS contact_directory_name_idx
  ON contact_directory(full_name);

CREATE INDEX IF NOT EXISTS contact_directory_department_idx
  ON contact_directory(department_id);

CREATE INDEX IF NOT EXISTS contact_directory_phone_idx
  ON contact_directory(phone);

-- 2. Allow tasks to be assigned to a directory contact without a login.
ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS assigned_contact_id uuid
  REFERENCES contact_directory(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS tasks_assigned_contact_idx
  ON tasks(assigned_contact_id);

-- 3. Meeting records.
CREATE TABLE IF NOT EXISTS meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  meeting_date timestamptz,
  venue text,
  department_id uuid REFERENCES departments(id) ON DELETE SET NULL,
  minutes text,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled','held','cancelled')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS meetings_date_idx
  ON meetings(meeting_date);

-- 4. Meeting PDF/document metadata and extracted text.
-- Actual file storage and upload API will be added in the next phase.
CREATE TABLE IF NOT EXISTS meeting_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  storage_path text,
  mime_type text NOT NULL DEFAULT 'application/pdf',
  file_size_bytes bigint,
  extracted_text text,
  processing_status text NOT NULL DEFAULT 'pending'
    CHECK (processing_status IN ('pending','processing','completed','failed')),
  processing_error text,
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS meeting_documents_meeting_idx
  ON meeting_documents(meeting_id);

-- 5. Action items detected from meeting minutes/PDF.
CREATE TABLE IF NOT EXISTS meeting_action_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  document_id uuid REFERENCES meeting_documents(id) ON DELETE SET NULL,
  task_id uuid REFERENCES tasks(id) ON DELETE SET NULL,
  task_title text NOT NULL,
  responsible_name text,
  contact_id uuid REFERENCES contact_directory(id) ON DELETE SET NULL,
  deadline date,
  confidence numeric(5,2),
  review_status text NOT NULL DEFAULT 'pending'
    CHECK (review_status IN ('pending','approved','rejected','converted')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS meeting_action_items_meeting_idx
  ON meeting_action_items(meeting_id);

-- 6. Reminders for directory contacts without OMAS accounts.
-- WhatsApp reminders are prepared as click-to-chat messages.
CREATE TABLE IF NOT EXISTS contact_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id uuid NOT NULL REFERENCES contact_directory(id) ON DELETE CASCADE,
  task_id uuid REFERENCES tasks(id) ON DELETE CASCADE,
  channel text NOT NULL
    CHECK (channel IN ('email','whatsapp_click')),
  recipient text NOT NULL,
  message text NOT NULL,
  scheduled_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','prepared','sent','failed','cancelled')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS contact_reminders_due_idx
  ON contact_reminders(status, scheduled_at);

-- 7. Keep updated timestamps consistent.
DROP TRIGGER IF EXISTS contact_directory_updated_at ON contact_directory;
CREATE TRIGGER contact_directory_updated_at
BEFORE UPDATE ON contact_directory
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS meetings_updated_at ON meetings;
CREATE TRIGGER meetings_updated_at
BEFORE UPDATE ON meetings
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

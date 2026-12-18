-- OMAS Cloudflare D1 schema (SQLite)
-- Apply this file to the D1 database named omas-db.
-- IDs and timestamps are supplied by the Worker API.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  name_en TEXT NOT NULL,
  name_ur TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS departments (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
  name_en TEXT NOT NULL,
  name_ur TEXT,
  head_user_id TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  employee_code TEXT NOT NULL UNIQUE,
  full_name_en TEXT NOT NULL,
  full_name_ur TEXT,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('super_admin','admin','department_head','supervisor','member')),
  department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
  reports_to TEXT REFERENCES users(id) ON DELETE SET NULL,
  preferred_language TEXT NOT NULL DEFAULT 'both' CHECK (preferred_language IN ('ur','en','both')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS task_categories (
  id TEXT PRIMARY KEY,
  name_en TEXT NOT NULL,
  name_ur TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1))
);

CREATE TABLE IF NOT EXISTS contact_directory (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  designation TEXT,
  department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
  phone TEXT,
  whatsapp_number TEXT,
  email TEXT,
  location TEXT,
  notes TEXT,
  linked_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS contact_directory_name_idx ON contact_directory(full_name);
CREATE INDEX IF NOT EXISTS contact_directory_department_idx ON contact_directory(department_id);
CREATE INDEX IF NOT EXISTS contact_directory_phone_idx ON contact_directory(phone);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  task_code TEXT UNIQUE,
  title_en TEXT NOT NULL,
  title_ur TEXT,
  description TEXT,
  department_id TEXT NOT NULL REFERENCES departments(id),
  category_id TEXT REFERENCES task_categories(id) ON DELETE SET NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  supervisor_id TEXT REFERENCES users(id),
  assigned_to TEXT REFERENCES users(id),
  assigned_contact_id TEXT REFERENCES contact_directory(id) ON DELETE SET NULL,
  approval_role TEXT NOT NULL DEFAULT 'supervisor' CHECK (approval_role IN ('supervisor','department_head','admin')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','submitted','changes_requested','approved','rejected','on_hold','cancelled')),
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  start_date TEXT,
  deadline TEXT,
  next_followup_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (deadline IS NULL OR start_date IS NULL OR deadline >= start_date)
);
CREATE INDEX IF NOT EXISTS tasks_dept_status_idx ON tasks(department_id,status);
CREATE INDEX IF NOT EXISTS tasks_assignee_deadline_idx ON tasks(assigned_to,deadline);
CREATE INDEX IF NOT EXISTS tasks_followup_idx ON tasks(next_followup_at);
CREATE INDEX IF NOT EXISTS tasks_assigned_contact_idx ON tasks(assigned_contact_id);

CREATE TABLE IF NOT EXISTS task_updates (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  updated_by TEXT NOT NULL REFERENCES users(id),
  status TEXT,
  progress INTEGER CHECK (progress BETWEEN 0 AND 100),
  remarks TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS task_approvals (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  requested_by TEXT NOT NULL REFERENCES users(id),
  approver_id TEXT REFERENCES users(id),
  approver_role TEXT NOT NULL CHECK (approver_role IN ('supervisor','department_head','admin')),
  decision TEXT NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending','approved','changes_requested','rejected')),
  remarks TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS followups (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  responsible_user_id TEXT NOT NULL REFERENCES users(id),
  followup_at TEXT NOT NULL,
  outcome TEXT,
  next_followup_at TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  title_en TEXT NOT NULL,
  title_ur TEXT,
  body_en TEXT NOT NULL,
  body_ur TEXT,
  channel TEXT NOT NULL DEFAULT 'inapp' CHECK (channel IN ('inapp','email','whatsapp')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','read')),
  scheduled_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sent_at TEXT,
  read_at TEXT,
  provider_message_id TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS notifications_user_status_idx ON notifications(user_id,status,scheduled_at);

CREATE TABLE IF NOT EXISTS performance_periods (
  id TEXT PRIMARY KEY,
  period_type TEXT NOT NULL CHECK (period_type IN ('daily','weekly','monthly','custom')),
  starts_on TEXT NOT NULL,
  ends_on TEXT NOT NULL,
  label TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (ends_on >= starts_on)
);

CREATE TABLE IF NOT EXISTS performance_targets (
  id TEXT PRIMARY KEY,
  department_id TEXT REFERENCES departments(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  period_type TEXT NOT NULL CHECK (period_type IN ('daily','weekly','monthly')),
  target_name_en TEXT NOT NULL,
  target_name_ur TEXT,
  target_value REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'tasks',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (department_id IS NOT NULL OR user_id IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS performance_records (
  id TEXT PRIMARY KEY,
  period_id TEXT NOT NULL REFERENCES performance_periods(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  department_id TEXT REFERENCES departments(id) ON DELETE CASCADE,
  tasks_assigned INTEGER NOT NULL DEFAULT 0,
  tasks_completed INTEGER NOT NULL DEFAULT 0,
  tasks_overdue INTEGER NOT NULL DEFAULT 0,
  on_time_completed INTEGER NOT NULL DEFAULT 0,
  quality_score REAL,
  supervisor_remarks TEXT,
  calculated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (user_id IS NOT NULL OR department_id IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  table_name TEXT NOT NULL,
  record_id TEXT,
  details TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS meetings (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  meeting_date TEXT,
  venue TEXT,
  department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
  minutes TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','held','cancelled')),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS meetings_date_idx ON meetings(meeting_date);

CREATE TABLE IF NOT EXISTS meeting_documents (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  storage_path TEXT,
  mime_type TEXT NOT NULL DEFAULT 'application/pdf',
  file_size_bytes INTEGER,
  extracted_text TEXT,
  processing_status TEXT NOT NULL DEFAULT 'pending' CHECK (processing_status IN ('pending','processing','completed','failed')),
  processing_error TEXT,
  uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS meeting_documents_meeting_idx ON meeting_documents(meeting_id);

CREATE TABLE IF NOT EXISTS meeting_action_items (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  document_id TEXT REFERENCES meeting_documents(id) ON DELETE SET NULL,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  task_title TEXT NOT NULL,
  responsible_name TEXT,
  contact_id TEXT REFERENCES contact_directory(id) ON DELETE SET NULL,
  deadline TEXT,
  confidence REAL,
  review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','approved','rejected','converted')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS meeting_action_items_meeting_idx ON meeting_action_items(meeting_id);

CREATE TABLE IF NOT EXISTS contact_reminders (
  id TEXT PRIMARY KEY,
  contact_id TEXT NOT NULL REFERENCES contact_directory(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('email','whatsapp_click')),
  recipient TEXT NOT NULL,
  message TEXT NOT NULL,
  scheduled_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','prepared','sent','failed','cancelled')),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS contact_reminders_due_idx ON contact_reminders(status,scheduled_at);

INSERT OR IGNORE INTO task_categories (id,name_en,name_ur) VALUES
('cat-daily','Daily Work','روزانہ کے امور'),
('cat-weekly','Weekly Work','ہفتہ وار امور'),
('cat-monthly','Monthly Work','ماہانہ امور'),
('cat-special','Special Assignment','خصوصی ذمہ داری'),
('cat-project','Project','منصوبہ'),
('cat-complaint','Complaint Follow-up','شکایت کا فالو اَپ');

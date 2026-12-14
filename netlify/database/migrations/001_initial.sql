-- OMAS: Office Management & Accountability System
-- PostgreSQL migration. The browser never connects directly to this database.

create extension if not exists pgcrypto;

create table if not exists organizations (
  id uuid primary key default gen_random_uuid(),
  name_en text not null,
  name_ur text,
  created_at timestamptz not null default now()
);

create table if not exists departments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references organizations(id) on delete cascade,
  parent_id uuid references departments(id) on delete set null,
  name_en text not null,
  name_ur text,
  head_user_id uuid,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  employee_code text unique not null,
  full_name_en text not null,
  full_name_ur text,
  email text unique not null,
  phone text,
  password_hash text not null,
  role text not null default 'member'
    check (role in ('super_admin','admin','department_head','supervisor','member')),
  department_id uuid references departments(id) on delete set null,
  reports_to uuid references users(id) on delete set null,
  preferred_language text not null default 'both'
    check (preferred_language in ('ur','en','both')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table departments drop constraint if exists departments_head_user_id_fkey;
alter table departments add constraint departments_head_user_id_fkey
  foreign key (head_user_id) references users(id) on delete set null;

create table if not exists sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists sessions_expiry_idx on sessions(expires_at);

create table if not exists task_categories (
  id uuid primary key default gen_random_uuid(),
  name_en text not null,
  name_ur text,
  is_active boolean not null default true
);

create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  task_code text unique,
  title_en text not null,
  title_ur text,
  description text,
  department_id uuid not null references departments(id),
  category_id uuid references task_categories(id) on delete set null,
  created_by uuid not null references users(id),
  supervisor_id uuid references users(id),
  assigned_to uuid references users(id),
  approval_role text not null default 'supervisor'
    check (approval_role in ('supervisor','department_head','admin')),
  priority text not null default 'normal'
    check (priority in ('low','normal','high','urgent')),
  status text not null default 'pending'
    check (status in ('pending','in_progress','submitted','changes_requested','approved','rejected','on_hold','cancelled')),
  progress smallint not null default 0 check (progress between 0 and 100),
  start_date date,
  deadline date,
  next_followup_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (deadline is null or start_date is null or deadline >= start_date)
);
create index if not exists tasks_dept_status_idx on tasks(department_id,status);
create index if not exists tasks_assignee_deadline_idx on tasks(assigned_to,deadline);
create index if not exists tasks_followup_idx on tasks(next_followup_at);

create table if not exists task_updates (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references tasks(id) on delete cascade,
  updated_by uuid not null references users(id),
  status text,
  progress smallint check (progress between 0 and 100),
  remarks text,
  created_at timestamptz not null default now()
);

create table if not exists task_approvals (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references tasks(id) on delete cascade,
  requested_by uuid not null references users(id),
  approver_id uuid references users(id),
  approver_role text not null check (approver_role in ('supervisor','department_head','admin')),
  decision text not null default 'pending'
    check (decision in ('pending','approved','changes_requested','rejected')),
  remarks text,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists followups (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references tasks(id) on delete cascade,
  responsible_user_id uuid not null references users(id),
  followup_at timestamptz not null,
  outcome text,
  next_followup_at timestamptz,
  created_by uuid not null references users(id),
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  task_id uuid references tasks(id) on delete cascade,
  title_en text not null,
  title_ur text,
  body_en text not null,
  body_ur text,
  channel text not null default 'inapp' check (channel in ('inapp','email','whatsapp')),
  status text not null default 'queued' check (status in ('queued','sent','failed','read')),
  scheduled_at timestamptz not null default now(),
  sent_at timestamptz,
  read_at timestamptz,
  provider_message_id text,
  error_message text,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_status_idx on notifications(user_id,status,scheduled_at);

create table if not exists performance_periods (
  id uuid primary key default gen_random_uuid(),
  period_type text not null check (period_type in ('daily','weekly','monthly','custom')),
  starts_on date not null,
  ends_on date not null,
  label text,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create table if not exists performance_targets (
  id uuid primary key default gen_random_uuid(),
  department_id uuid references departments(id) on delete cascade,
  user_id uuid references users(id) on delete cascade,
  period_type text not null check (period_type in ('daily','weekly','monthly')),
  target_name_en text not null,
  target_name_ur text,
  target_value numeric(12,2) not null default 0,
  unit text not null default 'tasks',
  created_at timestamptz not null default now(),
  check (department_id is not null or user_id is not null)
);
create table if not exists performance_records (
  id uuid primary key default gen_random_uuid(),
  period_id uuid not null references performance_periods(id) on delete cascade,
  user_id uuid references users(id) on delete cascade,
  department_id uuid references departments(id) on delete cascade,
  tasks_assigned integer not null default 0,
  tasks_completed integer not null default 0,
  tasks_overdue integer not null default 0,
  on_time_completed integer not null default 0,
  quality_score numeric(5,2),
  supervisor_remarks text,
  calculated_at timestamptz not null default now(),
  check (user_id is not null or department_id is not null)
);

create table if not exists audit_logs (
  id bigserial primary key,
  actor_id uuid references users(id) on delete set null,
  action text not null,
  table_name text not null,
  record_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create or replace function set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;
drop trigger if exists departments_updated_at on departments;
create trigger departments_updated_at before update on departments
for each row execute function set_updated_at();
drop trigger if exists users_updated_at on users;
create trigger users_updated_at before update on users
for each row execute function set_updated_at();
drop trigger if exists tasks_updated_at on tasks;
create trigger tasks_updated_at before update on tasks
for each row execute function set_updated_at();

create or replace function make_task_code()
returns trigger language plpgsql as $$
begin
  if new.task_code is null then
    new.task_code := 'OMAS-' || to_char(now(),'YYMM') || '-' || upper(substr(replace(new.id::text,'-',''),1,8));
  end if;
  return new;
end;
$$;
drop trigger if exists tasks_make_code on tasks;
create trigger tasks_make_code before insert on tasks
for each row execute function make_task_code();

insert into task_categories(name_en,name_ur) values
('Daily Work','روزانہ کے امور'),('Weekly Work','ہفتہ وار امور'),
('Monthly Work','ماہانہ امور'),('Special Assignment','خصوصی ذمہ داری'),
('Project','منصوبہ'),('Complaint Follow-up','شکایت کا فالو اَپ')
on conflict do nothing;

-- Stage 1: Secure Foundation Tables, Triggers & Constraints
-- Source of Truth: docs/product-requirements.md & docs/database-design.md

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Shared updated_at trigger helper
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- Append-only enforcement helper
CREATE OR REPLACE FUNCTION public.prevent_row_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only; UPDATE and DELETE are prohibited.', TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

-- 1. Organizations
CREATE TABLE public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL DEFAULT 'Workforce Tracker',
  timezone text NOT NULL DEFAULT 'Asia/Karachi',
  min_supported_desktop_version text NOT NULL DEFAULT '0.1.0',
  clock_in_grace_minutes integer NOT NULL DEFAULT 0 CHECK (clock_in_grace_minutes >= 0),
  heartbeat_interval_seconds integer NOT NULL DEFAULT 60 CHECK (heartbeat_interval_seconds >= 15),
  heartbeat_gap_threshold_seconds integer NOT NULL DEFAULT 300 CHECK (heartbeat_gap_threshold_seconds >= 60),
  allow_mid_session_work_mode_change boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_organizations_updated_at
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Teams (lead_user_id FK added after profiles exists)
CREATE TABLE public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  lead_user_id uuid NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_teams_updated_at
  BEFORE UPDATE ON public.teams
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. Profiles (linked 1:1 to auth.users)
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  full_name text NOT NULL,
  email text NOT NULL UNIQUE,
  role text NOT NULL CHECK (role IN ('super_admin', 'admin', 'team_lead', 'employee')),
  team_id uuid NULL REFERENCES public.teams(id) ON DELETE SET NULL,
  job_title text NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_profiles_role ON public.profiles(role);
CREATE INDEX idx_profiles_team_id ON public.profiles(team_id);
CREATE INDEX idx_profiles_is_active ON public.profiles(is_active);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.teams
  ADD CONSTRAINT fk_teams_lead_user
  FOREIGN KEY (lead_user_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- 4. Scoped Admin / Team Lead Grants
CREATE TABLE public.admin_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  scope_type text NOT NULL CHECK (scope_type IN ('all_employees', 'assigned_team', 'specific_team')),
  team_id uuid NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  can_view_screenshots boolean NOT NULL DEFAULT false,
  can_view_webcam boolean NOT NULL DEFAULT false,
  can_manage_employees boolean NOT NULL DEFAULT false,
  can_approve_timesheets boolean NOT NULL DEFAULT true,
  can_export_reports boolean NOT NULL DEFAULT true,
  granted_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz NULL,
  CONSTRAINT chk_specific_team_required CHECK (
    scope_type <> 'specific_team' OR team_id IS NOT NULL
  )
);

CREATE INDEX idx_admin_grants_user_active
  ON public.admin_grants(user_id) WHERE revoked_at IS NULL;

-- 5. Break Policies
CREATE TABLE public.break_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  min_break_minutes integer NOT NULL DEFAULT 0 CHECK (min_break_minutes >= 0),
  max_break_minutes integer NOT NULL DEFAULT 60 CHECK (max_break_minutes >= min_break_minutes),
  counts_toward_work_target boolean NOT NULL DEFAULT false,
  allowed_break_types text[] NOT NULL DEFAULT ARRAY['meal', 'short_rest', 'prayer', 'personal'],
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Flexible Work Schedule Templates
CREATE TABLE public.work_schedule_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  timezone text NOT NULL DEFAULT 'Asia/Karachi',
  work_days smallint[] NOT NULL DEFAULT ARRAY[1, 2, 3, 4, 5]::smallint[],
  target_minutes_per_day integer NULL CHECK (target_minutes_per_day IS NULL OR target_minutes_per_day > 0),
  target_minutes_per_week integer NOT NULL CHECK (target_minutes_per_week > 0),
  core_hours_start time NULL,
  core_hours_end time NULL,
  break_policy_id uuid NOT NULL REFERENCES public.break_policies(id) ON DELETE RESTRICT,
  effective_from date NOT NULL,
  effective_to date NULL CHECK (effective_to IS NULL OR effective_to >= effective_from),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Employee Schedule Assignments (non-overlapping date ranges)
CREATE TABLE public.employee_schedule_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  schedule_template_id uuid NOT NULL REFERENCES public.work_schedule_templates(id) ON DELETE RESTRICT,
  effective_from date NOT NULL,
  effective_to date NULL CHECK (effective_to IS NULL OR effective_to >= effective_from),
  assigned_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT excl_employee_schedule_overlap EXCLUDE USING gist (
    employee_id WITH =,
    daterange(effective_from, COALESCE(effective_to, 'infinity'::date), '[]') WITH &&
  )
);

CREATE INDEX idx_emp_schedule_lookup
  ON public.employee_schedule_assignments(employee_id, effective_from DESC);

-- 8. Holidays & Non-Working Days
CREATE TABLE public.holidays_and_non_working_days (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  holiday_date date NOT NULL,
  label text NOT NULL,
  team_id uuid NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_holidays_date ON public.holidays_and_non_working_days(holiday_date);

-- 9. Registered Devices
CREATE TABLE public.devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_fingerprint_hash text NOT NULL,
  device_name text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('win32')),
  os_version text NOT NULL,
  app_version text NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  revoked_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_device_emp_fingerprint UNIQUE (employee_id, device_fingerprint_hash)
);

CREATE INDEX idx_devices_employee ON public.devices(employee_id);

-- 10. Immutable Audit Logs
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id uuid NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_created ON public.audit_logs(created_at DESC);
CREATE INDEX idx_audit_logs_actor ON public.audit_logs(actor_user_id, created_at DESC);
CREATE INDEX idx_audit_logs_target ON public.audit_logs(target_type, target_id);

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_row_mutation();

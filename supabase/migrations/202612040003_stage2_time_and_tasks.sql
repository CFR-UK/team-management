-- Stage 2: Flexible Time Tracking, Append-Only Event Ledger & Tasks
-- Source of Truth: docs/product-requirements.md & docs/database-design.md

-- 1. Work Sessions
CREATE TABLE public.work_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  device_id uuid NOT NULL REFERENCES public.devices(id) ON DELETE RESTRICT,
  work_mode text NOT NULL CHECK (work_mode IN ('office', 'remote', 'other')),
  clock_in_at timestamptz NOT NULL,
  clock_out_at timestamptz NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'on_break', 'closed', 'needs_review')),
  clock_out_note text NULL,
  last_heartbeat_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_one_open_session_per_employee
  ON public.work_sessions(employee_id)
  WHERE status IN ('active', 'on_break');

CREATE INDEX idx_work_sessions_emp_clockin
  ON public.work_sessions(employee_id, clock_in_at DESC);

CREATE INDEX idx_work_sessions_status
  ON public.work_sessions(status);

CREATE TRIGGER trg_work_sessions_updated_at
  BEFORE UPDATE ON public.work_sessions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Append-Only Time Events Ledger
CREATE TABLE public.time_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  session_id uuid NULL REFERENCES public.work_sessions(id) ON DELETE RESTRICT,
  device_id uuid NOT NULL REFERENCES public.devices(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN (
    'clock_in', 'clock_out', 'work_mode_changed',
    'break_start', 'break_end',
    'task_start', 'task_pause', 'task_stop',
    'heartbeat', 'heartbeat_missed',
    'app_offline', 'app_online',
    'screen_locked', 'screen_unlocked',
    'sensitive_pause_start', 'sensitive_pause_end',
    'admin_adjustment'
  )),
  occurred_at_client timestamptz NOT NULL,
  received_at_server timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key uuid NOT NULL,
  anomaly_flags text[] NOT NULL DEFAULT ARRAY[]::text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_time_events_idempotency UNIQUE (employee_id, idempotency_key)
);

CREATE INDEX idx_time_events_session_seq
  ON public.time_events(session_id, received_at_server ASC);

CREATE INDEX idx_time_events_emp_time
  ON public.time_events(employee_id, received_at_server DESC);

CREATE TRIGGER trg_time_events_immutable
  BEFORE UPDATE OR DELETE ON public.time_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_row_mutation();

-- 3. Breaks
CREATE TABLE public.breaks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  session_id uuid NOT NULL REFERENCES public.work_sessions(id) ON DELETE RESTRICT,
  break_type text NOT NULL DEFAULT 'short_rest',
  started_at timestamptz NOT NULL,
  ended_at timestamptz NULL,
  duration_seconds integer NULL CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_one_open_break_per_session
  ON public.breaks(session_id)
  WHERE ended_at IS NULL;

CREATE INDEX idx_breaks_emp_started ON public.breaks(employee_id, started_at DESC);

-- 4. Projects
CREATE TABLE public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  client_name text NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_projects_updated_at
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. Tasks
CREATE TABLE public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text NULL,
  employee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  project_id uuid NULL REFERENCES public.projects(id) ON DELETE SET NULL,
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'blocked', 'completed')),
  source text NOT NULL CHECK (source IN ('employee_created', 'manager_assigned')),
  assigned_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  estimate_minutes integer NULL CHECK (estimate_minutes IS NULL OR estimate_minutes > 0),
  due_at timestamptz NULL,
  blocked_reason text NULL,
  completion_note text NULL,
  completed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_blocked_requires_reason CHECK (
    status <> 'blocked' OR (blocked_reason IS NOT NULL AND length(trim(blocked_reason)) > 0)
  )
);

CREATE INDEX idx_tasks_employee_status ON public.tasks(employee_id, status);

CREATE TRIGGER trg_tasks_updated_at
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. Immutable Task History
CREATE TABLE public.task_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  actor_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  changed_fields jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_task_history_task ON public.task_history(task_id, created_at DESC);

CREATE TRIGGER trg_task_history_immutable
  BEFORE UPDATE OR DELETE ON public.task_history
  FOR EACH ROW EXECUTE FUNCTION public.prevent_row_mutation();

CREATE OR REPLACE FUNCTION public.record_task_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  changes jsonb := '{}'::jsonb;
BEGIN
  IF NEW.title IS DISTINCT FROM OLD.title THEN
    changes := changes || jsonb_build_object('title', jsonb_build_object('old', OLD.title, 'new', NEW.title));
  END IF;
  IF NEW.employee_id IS DISTINCT FROM OLD.employee_id THEN
    changes := changes || jsonb_build_object('employee_id', jsonb_build_object('old', OLD.employee_id, 'new', NEW.employee_id));
  END IF;
  IF NEW.priority IS DISTINCT FROM OLD.priority THEN
    changes := changes || jsonb_build_object('priority', jsonb_build_object('old', OLD.priority, 'new', NEW.priority));
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    changes := changes || jsonb_build_object('status', jsonb_build_object('old', OLD.status, 'new', NEW.status));
  END IF;
  IF NEW.estimate_minutes IS DISTINCT FROM OLD.estimate_minutes THEN
    changes := changes || jsonb_build_object('estimate_minutes', jsonb_build_object('old', OLD.estimate_minutes, 'new', NEW.estimate_minutes));
  END IF;
  IF NEW.due_at IS DISTINCT FROM OLD.due_at THEN
    changes := changes || jsonb_build_object('due_at', jsonb_build_object('old', OLD.due_at, 'new', NEW.due_at));
  END IF;

  IF changes <> '{}'::jsonb THEN
    INSERT INTO public.task_history (task_id, actor_user_id, changed_fields)
    VALUES (NEW.id, auth.uid(), changes);
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_tasks_record_history
  AFTER UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.record_task_history();

-- 7. Task Time Entries (Non-overlapping active timer enforced by DB index)
CREATE TABLE public.task_time_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  session_id uuid NOT NULL REFERENCES public.work_sessions(id) ON DELETE RESTRICT,
  started_at timestamptz NOT NULL,
  ended_at timestamptz NULL,
  duration_seconds integer NULL CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  stop_reason text NULL,
  is_locked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_one_active_task_timer_per_employee
  ON public.task_time_entries(employee_id)
  WHERE ended_at IS NULL;

CREATE INDEX idx_task_time_entries_task ON public.task_time_entries(task_id, started_at DESC);

CREATE OR REPLACE FUNCTION public.guard_locked_task_time_entry()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.is_locked = true THEN
    RAISE EXCEPTION 'Locked task time entries cannot be modified or deleted.'
      USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_guard_locked_task_time_entry
  BEFORE UPDATE OR DELETE ON public.task_time_entries
  FOR EACH ROW EXECUTE FUNCTION public.guard_locked_task_time_entry();

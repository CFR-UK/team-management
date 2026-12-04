-- Stage 5: Timesheet Approvals, Correction Requests & Notifications
-- Source of Truth: docs/product-requirements.md & docs/database-design.md

-- 1. Timesheet Approvals
CREATE TABLE public.timesheet_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  period_start date NOT NULL,
  period_end date NOT NULL CHECK (period_end >= period_start),
  timezone text NOT NULL DEFAULT 'Asia/Karachi',
  recorded_work_seconds integer NOT NULL DEFAULT 0 CHECK (recorded_work_seconds >= 0),
  recorded_break_seconds integer NOT NULL DEFAULT 0 CHECK (recorded_break_seconds >= 0),
  target_work_seconds integer NOT NULL DEFAULT 0 CHECK (target_work_seconds >= 0),
  submitted_at timestamptz NULL,
  reviewed_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'approved', 'rejected')),
  review_note text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_timesheet_emp_period UNIQUE (employee_id, period_start, period_end)
);

CREATE INDEX idx_timesheet_status ON public.timesheet_approvals(status, period_start DESC);

CREATE TRIGGER trg_timesheet_approvals_updated_at
  BEFORE UPDATE ON public.timesheet_approvals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Correction Requests
CREATE TABLE public.correction_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  session_id uuid NULL REFERENCES public.work_sessions(id) ON DELETE SET NULL,
  timesheet_id uuid NULL REFERENCES public.timesheet_approvals(id) ON DELETE SET NULL,
  request_type text NOT NULL CHECK (request_type IN (
    'missed_clock_out',
    'missed_clock_in',
    'break_adjustment',
    'task_time_adjustment',
    'work_mode_correction'
  )),
  requested_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz NULL,
  review_note text NULL,
  resulting_event_id uuid NULL REFERENCES public.time_events(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_correction_requests_emp ON public.correction_requests(employee_id, created_at DESC);
CREATE INDEX idx_correction_requests_status ON public.correction_requests(status);

-- 3. Notifications
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  notification_type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_notifications_recipient ON public.notifications(recipient_user_id, created_at DESC);

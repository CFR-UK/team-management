-- Stage 2: Row Level Security Policies for Time Tracking & Tasks

-- Guard employee updates on tasks (cannot reassign or alter attribution/source)
CREATE OR REPLACE FUNCTION public.guard_task_employee_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_role text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  caller_role := public.auth_user_role();
  IF caller_role = 'employee' THEN
    IF NEW.employee_id IS DISTINCT FROM OLD.employee_id
       OR NEW.source IS DISTINCT FROM OLD.source
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.assigned_by IS DISTINCT FROM OLD.assigned_by THEN
      RAISE EXCEPTION 'Employees cannot reassign tasks or alter task attribution.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_task_employee_columns
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.guard_task_employee_columns();

-- Enable and FORCE RLS on all Stage 2 tables
ALTER TABLE public.work_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_sessions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.time_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.time_events FORCE ROW LEVEL SECURITY;

ALTER TABLE public.breaks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.breaks FORCE ROW LEVEL SECURITY;

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects FORCE ROW LEVEL SECURITY;

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks FORCE ROW LEVEL SECURITY;

ALTER TABLE public.task_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_history FORCE ROW LEVEL SECURITY;

ALTER TABLE public.task_time_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_time_entries FORCE ROW LEVEL SECURITY;

-- work_sessions (SELECT via RLS; mutations via sync-events Edge Function)
CREATE POLICY work_sessions_select_policy ON public.work_sessions
  FOR SELECT TO authenticated
  USING (public.can_access_employee(employee_id));

-- time_events (SELECT via RLS; inserts via sync-events Edge Function)
CREATE POLICY time_events_select_policy ON public.time_events
  FOR SELECT TO authenticated
  USING (public.can_access_employee(employee_id));

-- breaks (SELECT via RLS; mutations via sync-events Edge Function)
CREATE POLICY breaks_select_policy ON public.breaks
  FOR SELECT TO authenticated
  USING (public.can_access_employee(employee_id));

-- projects
CREATE POLICY projects_select_authenticated ON public.projects
  FOR SELECT TO authenticated
  USING (public.auth_user_role() IS NOT NULL);

CREATE POLICY projects_write_managers ON public.projects
  FOR ALL TO authenticated
  USING (public.auth_user_role() IN ('super_admin', 'admin'))
  WITH CHECK (public.auth_user_role() IN ('super_admin', 'admin'));

-- tasks
CREATE POLICY tasks_select_policy ON public.tasks
  FOR SELECT TO authenticated
  USING (public.can_access_employee(employee_id));

CREATE POLICY tasks_insert_policy ON public.tasks
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      employee_id = auth.uid()
      AND created_by = auth.uid()
      AND source = 'employee_created'
      AND assigned_by IS NULL
    )
    OR (
      public.auth_user_role() IN ('super_admin', 'admin', 'team_lead')
      AND public.can_access_employee(employee_id)
      AND created_by = auth.uid()
      AND source = 'manager_assigned'
      AND assigned_by = auth.uid()
    )
  );

CREATE POLICY tasks_update_policy ON public.tasks
  FOR UPDATE TO authenticated
  USING (public.can_access_employee(employee_id))
  WITH CHECK (public.can_access_employee(employee_id));

-- Only Super Admin can delete tasks (employees cannot delete historical records)
CREATE POLICY tasks_delete_super_admin ON public.tasks
  FOR DELETE TO authenticated
  USING (public.auth_user_role() = 'super_admin');

-- task_history
CREATE POLICY task_history_select_policy ON public.task_history
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.id = task_id AND public.can_access_employee(t.employee_id)
    )
  );

-- task_time_entries (SELECT via RLS; mutations via sync-events Edge Function)
CREATE POLICY task_time_entries_select_policy ON public.task_time_entries
  FOR SELECT TO authenticated
  USING (public.can_access_employee(employee_id));

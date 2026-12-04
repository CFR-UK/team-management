-- Stage 5: RLS Policies for Timesheets, Correction Requests & Notifications

CREATE OR REPLACE FUNCTION public.can_approve_for_employee(target_employee_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.auth_user_role() = 'super_admin'
    OR (
      public.can_access_employee(target_employee_id)
      AND (
        public.auth_user_role() = 'team_lead'
        OR EXISTS (
          SELECT 1 FROM public.admin_grants g
          WHERE g.user_id = auth.uid()
            AND g.revoked_at IS NULL
            AND g.can_approve_timesheets = true
        )
      )
    );
$$;

ALTER TABLE public.timesheet_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timesheet_approvals FORCE ROW LEVEL SECURITY;

ALTER TABLE public.correction_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.correction_requests FORCE ROW LEVEL SECURITY;

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications FORCE ROW LEVEL SECURITY;

-- timesheet_approvals: SELECT scoped; mutations via reconcile-timesheet Edge Function
CREATE POLICY timesheet_approvals_select_policy ON public.timesheet_approvals
  FOR SELECT TO authenticated
  USING (public.can_access_employee(employee_id));

-- correction_requests: employees view/submit own; approvers view scoped
CREATE POLICY correction_requests_select_policy ON public.correction_requests
  FOR SELECT TO authenticated
  USING (public.can_access_employee(employee_id));

CREATE POLICY correction_requests_insert_own ON public.correction_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    employee_id = auth.uid()
    AND status = 'pending'
    AND reviewed_by IS NULL
    AND resulting_event_id IS NULL
  );

-- notifications: strictly private to recipient
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT TO authenticated
  USING (recipient_user_id = auth.uid());

CREATE POLICY notifications_update_own ON public.notifications
  FOR UPDATE TO authenticated
  USING (recipient_user_id = auth.uid())
  WITH CHECK (recipient_user_id = auth.uid());

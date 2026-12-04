-- Stage 1: Row Level Security Helpers, Triggers & Policies
-- Enforces role isolation at the PostgreSQL layer (never trusts user_metadata).

-- Trusted role resolution from profiles table (never user_metadata)
CREATE OR REPLACE FUNCTION public.auth_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.profiles
  WHERE id = auth.uid()
    AND is_active = true;
$$;

CREATE OR REPLACE FUNCTION public.auth_user_team_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT team_id
  FROM public.profiles
  WHERE id = auth.uid()
    AND is_active = true;
$$;

CREATE OR REPLACE FUNCTION public.can_access_employee(target_employee_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    target_employee_id = auth.uid()
    OR public.auth_user_role() = 'super_admin'
    OR (
      public.auth_user_role() = 'team_lead'
      AND EXISTS (
        SELECT 1
        FROM public.profiles target_p
        LEFT JOIN public.teams t ON t.id = target_p.team_id
        WHERE target_p.id = target_employee_id
          AND (
            t.lead_user_id = auth.uid()
            OR (target_p.team_id IS NOT NULL AND target_p.team_id = public.auth_user_team_id())
          )
      )
    )
    OR EXISTS (
      SELECT 1
      FROM public.admin_grants g
      JOIN public.profiles target_p ON target_p.id = target_employee_id
      LEFT JOIN public.teams t ON t.id = target_p.team_id
      WHERE g.user_id = auth.uid()
        AND g.revoked_at IS NULL
        AND (
          (g.scope_type = 'all_employees' AND public.auth_user_role() = 'admin')
          OR (g.scope_type = 'specific_team' AND g.team_id = target_p.team_id)
          OR (g.scope_type = 'assigned_team' AND t.lead_user_id = auth.uid())
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_employees_for_target(target_employee_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.auth_user_role() = 'super_admin'
    OR (
      public.auth_user_role() = 'admin'
      AND EXISTS (
        SELECT 1
        FROM public.admin_grants g
        JOIN public.profiles target_p ON target_p.id = target_employee_id
        WHERE g.user_id = auth.uid()
          AND g.revoked_at IS NULL
          AND g.can_manage_employees = true
          AND target_p.role IN ('employee', 'team_lead')
          AND (
            g.scope_type = 'all_employees'
            OR (g.scope_type = 'specific_team' AND g.team_id = target_p.team_id)
          )
      )
    );
$$;

-- Column guard: prevent non-super_admin direct updates to privileged profile fields
CREATE OR REPLACE FUNCTION public.guard_profile_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_role text;
BEGIN
  -- Allow privileged migrations/service_role (auth.uid() IS NULL)
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  caller_role := public.auth_user_role();

  IF caller_role IS DISTINCT FROM 'super_admin' THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.team_id IS DISTINCT FROM OLD.team_id
       OR NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Only Super Admin (via manage-user) can change role, active status, team, or email.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_profile_privileged_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_privileged_columns();

-- Enable and FORCE RLS on every Stage 1 table
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations FORCE ROW LEVEL SECURITY;

ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams FORCE ROW LEVEL SECURITY;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.admin_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_grants FORCE ROW LEVEL SECURITY;

ALTER TABLE public.break_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.break_policies FORCE ROW LEVEL SECURITY;

ALTER TABLE public.work_schedule_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_schedule_templates FORCE ROW LEVEL SECURITY;

ALTER TABLE public.employee_schedule_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_schedule_assignments FORCE ROW LEVEL SECURITY;

ALTER TABLE public.holidays_and_non_working_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holidays_and_non_working_days FORCE ROW LEVEL SECURITY;

ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.devices FORCE ROW LEVEL SECURITY;

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;

-- Organizations policies
CREATE POLICY organizations_select_authenticated ON public.organizations
  FOR SELECT TO authenticated
  USING (public.auth_user_role() IS NOT NULL);

CREATE POLICY organizations_update_super_admin ON public.organizations
  FOR UPDATE TO authenticated
  USING (public.auth_user_role() = 'super_admin')
  WITH CHECK (public.auth_user_role() = 'super_admin');

-- Teams policies
CREATE POLICY teams_select_policy ON public.teams
  FOR SELECT TO authenticated
  USING (
    public.auth_user_role() IN ('super_admin', 'admin')
    OR lead_user_id = auth.uid()
    OR id = public.auth_user_team_id()
  );

CREATE POLICY teams_insert_super_admin ON public.teams
  FOR INSERT TO authenticated
  WITH CHECK (public.auth_user_role() = 'super_admin');

CREATE POLICY teams_update_super_admin ON public.teams
  FOR UPDATE TO authenticated
  USING (public.auth_user_role() = 'super_admin')
  WITH CHECK (public.auth_user_role() = 'super_admin');

CREATE POLICY teams_delete_super_admin ON public.teams
  FOR DELETE TO authenticated
  USING (public.auth_user_role() = 'super_admin');

-- Profiles policies
CREATE POLICY profiles_select_policy ON public.profiles
  FOR SELECT TO authenticated
  USING (public.can_access_employee(id));

CREATE POLICY profiles_update_self_or_super_admin ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.auth_user_role() = 'super_admin')
  WITH CHECK (id = auth.uid() OR public.auth_user_role() = 'super_admin');

-- Admin Grants policies
CREATE POLICY admin_grants_select_policy ON public.admin_grants
  FOR SELECT TO authenticated
  USING (
    public.auth_user_role() = 'super_admin'
    OR user_id = auth.uid()
  );

CREATE POLICY admin_grants_insert_super_admin ON public.admin_grants
  FOR INSERT TO authenticated
  WITH CHECK (public.auth_user_role() = 'super_admin');

CREATE POLICY admin_grants_update_super_admin ON public.admin_grants
  FOR UPDATE TO authenticated
  USING (public.auth_user_role() = 'super_admin')
  WITH CHECK (public.auth_user_role() = 'super_admin');

-- Break Policies
CREATE POLICY break_policies_select_authenticated ON public.break_policies
  FOR SELECT TO authenticated
  USING (public.auth_user_role() IS NOT NULL);

CREATE POLICY break_policies_write_super_admin ON public.break_policies
  FOR ALL TO authenticated
  USING (public.auth_user_role() = 'super_admin')
  WITH CHECK (public.auth_user_role() = 'super_admin');

-- Work Schedule Templates
CREATE POLICY schedule_templates_select_policy ON public.work_schedule_templates
  FOR SELECT TO authenticated
  USING (
    public.auth_user_role() IN ('super_admin', 'admin', 'team_lead')
    OR EXISTS (
      SELECT 1 FROM public.employee_schedule_assignments esa
      WHERE esa.schedule_template_id = id AND esa.employee_id = auth.uid()
    )
  );

CREATE POLICY schedule_templates_write_super_admin ON public.work_schedule_templates
  FOR ALL TO authenticated
  USING (public.auth_user_role() = 'super_admin')
  WITH CHECK (public.auth_user_role() = 'super_admin');

-- Employee Schedule Assignments
CREATE POLICY emp_schedule_select_policy ON public.employee_schedule_assignments
  FOR SELECT TO authenticated
  USING (public.can_access_employee(employee_id));

CREATE POLICY emp_schedule_write_super_admin ON public.employee_schedule_assignments
  FOR ALL TO authenticated
  USING (public.auth_user_role() = 'super_admin')
  WITH CHECK (public.auth_user_role() = 'super_admin');

-- Holidays
CREATE POLICY holidays_select_policy ON public.holidays_and_non_working_days
  FOR SELECT TO authenticated
  USING (
    public.auth_user_role() IN ('super_admin', 'admin', 'team_lead')
    OR team_id IS NULL
    OR team_id = public.auth_user_team_id()
  );

CREATE POLICY holidays_write_super_admin ON public.holidays_and_non_working_days
  FOR ALL TO authenticated
  USING (public.auth_user_role() = 'super_admin')
  WITH CHECK (public.auth_user_role() = 'super_admin');

-- Devices
CREATE POLICY devices_select_policy ON public.devices
  FOR SELECT TO authenticated
  USING (public.can_access_employee(employee_id));

CREATE POLICY devices_update_super_admin ON public.devices
  FOR UPDATE TO authenticated
  USING (public.auth_user_role() = 'super_admin')
  WITH CHECK (public.auth_user_role() = 'super_admin');

-- Audit Logs (SELECT for Super Admin only; writes via Edge Functions / DB triggers)
CREATE POLICY audit_logs_select_super_admin ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.auth_user_role() = 'super_admin');

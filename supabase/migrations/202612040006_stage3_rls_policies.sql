-- Stage 3: RLS Policies for Monitoring Policies, Consent & Evidence Metadata

CREATE OR REPLACE FUNCTION public.has_evidence_grant(
  target_employee_id uuid,
  evidence_kind text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.auth_user_role() = 'super_admin'
    OR EXISTS (
      SELECT 1
      FROM public.admin_grants g
      JOIN public.profiles target_p ON target_p.id = target_employee_id
      LEFT JOIN public.teams t ON t.id = target_p.team_id
      WHERE g.user_id = auth.uid()
        AND g.revoked_at IS NULL
        AND (
          (evidence_kind = 'screenshot' AND g.can_view_screenshots = true)
          OR (evidence_kind = 'webcam_verification' AND g.can_view_webcam = true)
        )
        AND (
          (g.scope_type = 'all_employees' AND public.auth_user_role() = 'admin')
          OR (g.scope_type = 'specific_team' AND g.team_id = target_p.team_id)
          OR (g.scope_type = 'assigned_team' AND t.lead_user_id = auth.uid())
        )
    );
$$;

ALTER TABLE public.monitoring_policy_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monitoring_policy_versions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.consent_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consent_records FORCE ROW LEVEL SECURITY;

ALTER TABLE public.evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence FORCE ROW LEVEL SECURITY;

-- monitoring_policy_versions: readable by all authenticated users; published via Super Admin Edge Function
CREATE POLICY policy_versions_select_authenticated ON public.monitoring_policy_versions
  FOR SELECT TO authenticated
  USING (public.auth_user_role() IS NOT NULL);

-- consent_records: employees manage own consent; managers see status per scope
CREATE POLICY consent_records_select_policy ON public.consent_records
  FOR SELECT TO authenticated
  USING (public.can_access_employee(employee_id));

CREATE POLICY consent_records_insert_own ON public.consent_records
  FOR INSERT TO authenticated
  WITH CHECK (employee_id = auth.uid());

CREATE POLICY consent_records_update_own ON public.consent_records
  FOR UPDATE TO authenticated
  USING (employee_id = auth.uid())
  WITH CHECK (employee_id = auth.uid());

-- evidence: employee sees own capture status metadata; admins/leads ONLY when has_evidence_grant() is true
CREATE POLICY evidence_select_policy ON public.evidence
  FOR SELECT TO authenticated
  USING (
    employee_id = auth.uid()
    OR public.has_evidence_grant(employee_id, evidence_type)
  );

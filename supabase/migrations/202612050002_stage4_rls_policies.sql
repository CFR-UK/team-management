-- Stage 4: Row Level Security Policies for Verification Reviews

ALTER TABLE public.verification_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_reviews FORCE ROW LEVEL SECURITY;

-- Owning employee can view reviews of their own verification evidence;
-- Managers/Admins can view only with has_evidence_grant(..., 'webcam_verification').
CREATE POLICY verification_reviews_select_policy ON public.verification_reviews
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.evidence e
      WHERE e.id = evidence_id
        AND (
          e.employee_id = auth.uid()
          OR public.has_evidence_grant(e.employee_id, 'webcam_verification')
        )
    )
  );

-- Direct inserts: employee may dispute own verification; granted reviewers may review via Edge or RLS
CREATE POLICY verification_reviews_insert_policy ON public.verification_reviews
  FOR INSERT TO authenticated
  WITH CHECK (
    reviewer_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.evidence e
      WHERE e.id = evidence_id
        AND e.evidence_type = 'webcam_verification'
        AND (
          (e.employee_id = auth.uid() AND status = 'employee_disputed')
          OR (
            status IN ('verified', 'not_clear', 'not_available')
            AND public.has_evidence_grant(e.employee_id, 'webcam_verification')
          )
        )
    )
  );

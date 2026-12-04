-- Stage 4: Manual Webcam Verification Reviews & Employee Disputes
-- Source of Truth: docs/product-requirements.md (Section 4.5, Section E)

CREATE TABLE public.verification_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evidence_id uuid NOT NULL REFERENCES public.evidence(id) ON DELETE CASCADE,
  reviewer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN (
    'pending',
    'verified',
    'not_clear',
    'not_available',
    'employee_disputed'
  )),
  reason text NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_not_clear_requires_reason CHECK (
    status <> 'not_clear' OR (reason IS NOT NULL AND length(trim(reason)) > 0)
  ),
  CONSTRAINT chk_disputed_requires_reason CHECK (
    status <> 'employee_disputed' OR (reason IS NOT NULL AND length(trim(reason)) > 0)
  )
);

CREATE INDEX idx_verification_reviews_evidence
  ON public.verification_reviews(evidence_id, reviewed_at DESC);

CREATE TRIGGER trg_verification_reviews_immutable
  BEFORE UPDATE OR DELETE ON public.verification_reviews
  FOR EACH ROW EXECUTE FUNCTION public.prevent_row_mutation();

-- Sync latest verification_reviews.status back to evidence.review_status
CREATE OR REPLACE FUNCTION public.sync_evidence_review_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.evidence
  SET review_status = NEW.status
  WHERE id = NEW.evidence_id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_sync_evidence_review_status
  AFTER INSERT ON public.verification_reviews
  FOR EACH ROW EXECUTE FUNCTION public.sync_evidence_review_status();

-- Stage 3: Monitoring Policy Versions, Consent Records, Private Evidence Metadata & Storage Buckets
-- Source of Truth: docs/product-requirements.md & docs/database-design.md

-- 1. Immutable Monitoring Policy Versions
CREATE TABLE public.monitoring_policy_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  notice_version text NOT NULL,
  screenshot_enabled boolean NOT NULL DEFAULT true,
  screenshot_mode text NOT NULL CHECK (screenshot_mode IN ('fixed', 'randomized')),
  screenshot_interval_minutes integer NULL CHECK (screenshot_interval_minutes IS NULL OR screenshot_interval_minutes BETWEEN 5 AND 180),
  random_min_interval_minutes integer NULL CHECK (random_min_interval_minutes IS NULL OR random_min_interval_minutes BETWEEN 5 AND 180),
  random_max_interval_minutes integer NULL CHECK (random_max_interval_minutes IS NULL OR random_max_interval_minutes BETWEEN 5 AND 180),
  capture_scope text NOT NULL DEFAULT 'selected_display' CHECK (capture_scope IN ('selected_display', 'all_displays')),
  capture_during_breaks boolean NOT NULL DEFAULT false CHECK (capture_during_breaks = false),
  capture_outside_active_session boolean NOT NULL DEFAULT false CHECK (capture_outside_active_session = false),
  webcam_enabled boolean NOT NULL DEFAULT false,
  webcam_interval_minutes integer NULL CHECK (webcam_interval_minutes IS NULL OR webcam_interval_minutes BETWEEN 15 AND 240),
  screenshot_retention_days integer NOT NULL DEFAULT 30 CHECK (screenshot_retention_days BETWEEN 1 AND 365),
  webcam_retention_days integer NOT NULL DEFAULT 7 CHECK (webcam_retention_days BETWEEN 1 AND 90),
  effective_from timestamptz NOT NULL,
  superseded_at timestamptz NULL,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_fixed_interval_present CHECK (
    screenshot_mode <> 'fixed' OR screenshot_interval_minutes IS NOT NULL
  ),
  CONSTRAINT chk_randomized_bounds_valid CHECK (
    screenshot_mode <> 'randomized'
    OR (
      random_min_interval_minutes IS NOT NULL
      AND random_max_interval_minutes IS NOT NULL
      AND random_max_interval_minutes >= random_min_interval_minutes
    )
  )
);

CREATE UNIQUE INDEX uq_monitoring_policy_version_num
  ON public.monitoring_policy_versions(version);

CREATE INDEX idx_monitoring_policy_effective
  ON public.monitoring_policy_versions(effective_from DESC);

-- Prevent rewriting historical policy parameters (only superseded_at may be stamped)
CREATE OR REPLACE FUNCTION public.guard_policy_version_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'monitoring_policy_versions cannot be deleted.' USING ERRCODE = '42501';
  END IF;
  IF NEW.name IS DISTINCT FROM OLD.name
     OR NEW.version IS DISTINCT FROM OLD.version
     OR NEW.notice_version IS DISTINCT FROM OLD.notice_version
     OR NEW.screenshot_enabled IS DISTINCT FROM OLD.screenshot_enabled
     OR NEW.screenshot_mode IS DISTINCT FROM OLD.screenshot_mode
     OR NEW.screenshot_interval_minutes IS DISTINCT FROM OLD.screenshot_interval_minutes
     OR NEW.random_min_interval_minutes IS DISTINCT FROM OLD.random_min_interval_minutes
     OR NEW.random_max_interval_minutes IS DISTINCT FROM OLD.random_max_interval_minutes
     OR NEW.capture_scope IS DISTINCT FROM OLD.capture_scope
     OR NEW.webcam_enabled IS DISTINCT FROM OLD.webcam_enabled
     OR NEW.webcam_interval_minutes IS DISTINCT FROM OLD.webcam_interval_minutes
     OR NEW.screenshot_retention_days IS DISTINCT FROM OLD.screenshot_retention_days
     OR NEW.webcam_retention_days IS DISTINCT FROM OLD.webcam_retention_days
     OR NEW.effective_from IS DISTINCT FROM OLD.effective_from THEN
    RAISE EXCEPTION 'Historical monitoring_policy_versions snapshots are immutable.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_monitoring_policy_immutable
  BEFORE UPDATE OR DELETE ON public.monitoring_policy_versions
  FOR EACH ROW EXECUTE FUNCTION public.guard_policy_version_immutability();

-- Link work_sessions to the policy version active when session started
ALTER TABLE public.work_sessions
  ADD COLUMN IF NOT EXISTS policy_version_id uuid NULL REFERENCES public.monitoring_policy_versions(id) ON DELETE RESTRICT;

-- 2. Consent Records
CREATE TABLE public.consent_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  consent_type text NOT NULL CHECK (consent_type IN ('monitoring_notice', 'webcam_verification')),
  notice_version text NOT NULL,
  policy_version_id uuid NOT NULL REFERENCES public.monitoring_policy_versions(id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN ('accepted', 'consent_not_granted', 'withdrawn')),
  accepted_at timestamptz NULL,
  withdrawn_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_consent_records_emp_type
  ON public.consent_records(employee_id, consent_type, created_at DESC);

-- 3. Evidence Metadata (bytes reside strictly in private Storage buckets)
CREATE TABLE public.evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  session_id uuid NOT NULL REFERENCES public.work_sessions(id) ON DELETE RESTRICT,
  device_id uuid NOT NULL REFERENCES public.devices(id) ON DELETE RESTRICT,
  evidence_type text NOT NULL CHECK (evidence_type IN ('screenshot', 'webcam_verification')),
  storage_bucket text NOT NULL CHECK (storage_bucket IN ('evidence-screenshots', 'evidence-webcam')),
  storage_path text NULL UNIQUE,
  mime_type text NULL,
  byte_size integer NULL CHECK (byte_size IS NULL OR byte_size > 0),
  captured_at timestamptz NOT NULL,
  upload_status text NOT NULL CHECK (upload_status IN ('pending', 'uploaded', 'failed', 'skipped')),
  failure_reason text NULL,
  policy_version_id uuid NOT NULL REFERENCES public.monitoring_policy_versions(id) ON DELETE RESTRICT,
  review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'verified', 'not_clear', 'not_available', 'employee_disputed')),
  delete_after timestamptz NOT NULL,
  deleted_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_bucket_matches_type CHECK (
    (evidence_type = 'screenshot' AND storage_bucket = 'evidence-screenshots')
    OR (evidence_type = 'webcam_verification' AND storage_bucket = 'evidence-webcam')
  )
);

CREATE INDEX idx_evidence_emp_captured ON public.evidence(employee_id, captured_at DESC);
CREATE INDEX idx_evidence_retention ON public.evidence(delete_after) WHERE deleted_at IS NULL;
CREATE INDEX idx_evidence_review ON public.evidence(evidence_type, review_status);

-- Create private Storage buckets when storage.buckets exists (Supabase environment)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES
      ('evidence-screenshots', 'evidence-screenshots', false, 3145728, ARRAY['image/webp', 'image/jpeg']),
      ('evidence-webcam', 'evidence-webcam', false, 2097152, ARRAY['image/webp', 'image/jpeg'])
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

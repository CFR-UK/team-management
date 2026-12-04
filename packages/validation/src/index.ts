import { z } from 'zod';
import {
  CAPTURE_SCOPES,
  CORRECTION_REQUEST_TYPES,
  EVENT_TYPES,
  EVIDENCE_TYPES,
  MVP_REPORT_TYPES,
  SCOPE_TYPES,
  SCREENSHOT_MODES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  USER_ROLES,
  WORK_MODES,
} from '@wfm/shared-types';

export const SignInCredentialsSchema = z.object({
  email: z.string().trim().email('Enter a valid work email address.'),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
});

export const UserRoleSchema = z.enum(USER_ROLES);
export const ScopeTypeSchema = z.enum(SCOPE_TYPES);
export const WorkModeSchema = z.enum(WORK_MODES);
export const EventTypeSchema = z.enum(EVENT_TYPES);
export const TaskPrioritySchema = z.enum(TASK_PRIORITIES);
export const TaskStatusSchema = z.enum(TASK_STATUSES);

export const CreateUserSchema = z.object({
  action: z.literal('create_user'),
  email: z.string().trim().email(),
  password: z.string().min(10, 'Initial password must be at least 10 characters.').max(128),
  full_name: z.string().trim().min(2).max(120),
  role: UserRoleSchema,
  team_id: z.string().uuid().nullable(),
  job_title: z.string().trim().max(120).nullable(),
});

export const UpdateUserSchema = z.object({
  action: z.literal('update_user'),
  user_id: z.string().uuid(),
  full_name: z.string().trim().min(2).max(120).optional(),
  role: UserRoleSchema.optional(),
  team_id: z.string().uuid().nullable().optional(),
  job_title: z.string().trim().max(120).nullable().optional(),
  is_active: z.boolean().optional(),
});

export const ManageUserSchema = z.discriminatedUnion('action', [
  CreateUserSchema,
  UpdateUserSchema,
]);

export const AdminGrantSchema = z
  .object({
    user_id: z.string().uuid(),
    scope_type: ScopeTypeSchema,
    team_id: z.string().uuid().nullable(),
    can_view_screenshots: z.boolean(),
    can_view_webcam: z.boolean(),
    can_manage_employees: z.boolean(),
    can_approve_timesheets: z.boolean(),
    can_export_reports: z.boolean(),
  })
  .refine(
    (data) => data.scope_type !== 'specific_team' || data.team_id !== null,
    { message: 'team_id is required when scope_type is specific_team', path: ['team_id'] }
  );

export const RegisterDeviceSchema = z.object({
  device_fingerprint_hash: z.string().regex(/^[a-f0-9]{64}$/i, 'Expected SHA-256 hex digest'),
  device_name: z.string().trim().min(1).max(128),
  platform: z.literal('win32'),
  os_version: z.string().trim().min(1).max(64),
  app_version: z.string().regex(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/, 'Expected semver string'),
});

export const CreateTeamSchema = z.object({
  name: z.string().trim().min(2).max(80),
  lead_user_id: z.string().uuid().nullable(),
});

// Stage 2: Time events, tasks, projects & flexible schedules
export const SafeEventMetadataSchema = z
  .record(z.unknown())
  .refine((obj) => JSON.stringify(obj).length <= 4096, 'Metadata payload exceeds 4KB limit');

export const SyncEventInputSchema = z.object({
  idempotency_key: z.string().uuid(),
  event_type: EventTypeSchema,
  occurred_at_client: z.string().datetime({ offset: true }),
  device_id: z.string().uuid(),
  session_id: z.string().uuid().nullable().optional(),
  metadata: SafeEventMetadataSchema.optional().default({}),
});

export const SyncEventsRequestSchema = z.object({
  events: z.array(SyncEventInputSchema).min(1).max(100),
});

export const CreateProjectSchema = z.object({
  name: z.string().trim().min(2).max(120),
  client_name: z.string().trim().max(120).nullable().optional(),
});

export const CreateTaskSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(4000).nullable().optional(),
  employee_id: z.string().uuid().optional(),
  project_id: z.string().uuid().nullable().optional(),
  priority: TaskPrioritySchema.default('normal'),
  estimate_minutes: z.number().int().positive().max(10_000).nullable().optional(),
  due_at: z.string().datetime({ offset: true }).nullable().optional(),
});

export const UpdateTaskSchema = z
  .object({
    task_id: z.string().uuid(),
    title: z.string().trim().min(2).max(200).optional(),
    description: z.string().trim().max(4000).nullable().optional(),
    project_id: z.string().uuid().nullable().optional(),
    priority: TaskPrioritySchema.optional(),
    status: TaskStatusSchema.optional(),
    estimate_minutes: z.number().int().positive().max(10_000).nullable().optional(),
    due_at: z.string().datetime({ offset: true }).nullable().optional(),
    blocked_reason: z.string().trim().max(500).nullable().optional(),
    completion_note: z.string().trim().max(1000).nullable().optional(),
  })
  .refine(
    (data) =>
      data.status !== 'blocked' ||
      (typeof data.blocked_reason === 'string' && data.blocked_reason.trim().length > 0),
    { message: 'A reason is required when marking a task Blocked.', path: ['blocked_reason'] }
  );

export const CreateBreakPolicySchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    min_break_minutes: z.number().int().min(0).max(240),
    max_break_minutes: z.number().int().min(0).max(480),
    counts_toward_work_target: z.boolean(),
    allowed_break_types: z.array(z.string().trim().min(1).max(40)).min(1),
  })
  .refine((v) => v.max_break_minutes >= v.min_break_minutes, {
    message: 'max_break_minutes must be >= min_break_minutes',
    path: ['max_break_minutes'],
  });

export const CreateScheduleTemplateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  timezone: z.string().trim().min(3).max(64).default('Asia/Karachi'),
  work_days: z.array(z.number().int().min(1).max(7)).min(1).max(7),
  target_minutes_per_day: z.number().int().positive().max(1440).nullable(),
  target_minutes_per_week: z.number().int().positive().max(10080),
  core_hours_start: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
  core_hours_end: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
  break_policy_id: z.string().uuid(),
  effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  effective_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

export const AssignScheduleSchema = z.object({
  employee_id: z.string().uuid(),
  schedule_template_id: z.string().uuid(),
  effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  effective_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

export const CreateHolidaySchema = z.object({
  holiday_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  label: z.string().trim().min(2).max(120),
  team_id: z.string().uuid().nullable().optional(),
});

export const ClockOutNoteSchema = z.string().max(500).optional();
export const BreakTypeSchema = z.string().trim().min(1).max(40);
export const TaskIdSchema = z.string().uuid();
export const OptionalBooleanSchema = z.boolean().optional();
export const PauseReasonSchema = z.string().max(120).optional();
export const CompletionNoteSchema = z.string().max(1000).optional();
export const DateIsoFilterSchema = z.string().max(32).optional();

// Stage 3: Monitoring Policy, Consent & Evidence Schemas
export const ScreenshotModeSchema = z.enum(SCREENSHOT_MODES);
export const CaptureScopeSchema = z.enum(CAPTURE_SCOPES);
export const EvidenceTypeSchema = z.enum(EVIDENCE_TYPES);

export const PublishPolicySchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    notice_version: z.string().trim().min(1).max(40),
    screenshot_enabled: z.boolean(),
    screenshot_mode: ScreenshotModeSchema,
    screenshot_interval_minutes: z.number().int().min(5).max(180).nullable(),
    random_min_interval_minutes: z.number().int().min(5).max(180).nullable(),
    random_max_interval_minutes: z.number().int().min(5).max(180).nullable(),
    capture_scope: CaptureScopeSchema.default('selected_display'),
    webcam_enabled: z.boolean().default(false),
    webcam_interval_minutes: z.number().int().min(15).max(240).nullable().default(null),
    screenshot_retention_days: z.number().int().min(1).max(365),
    webcam_retention_days: z.number().int().min(1).max(90),
    effective_from: z.string().datetime({ offset: true }),
  })
  .refine(
    (v) =>
      v.screenshot_mode !== 'fixed' ||
      (v.screenshot_interval_minutes !== null && v.screenshot_interval_minutes >= 5),
    {
      message: 'Fixed mode requires screenshot_interval_minutes >= 5.',
      path: ['screenshot_interval_minutes'],
    }
  )
  .refine(
    (v) =>
      v.screenshot_mode !== 'randomized' ||
      (v.random_min_interval_minutes !== null &&
        v.random_max_interval_minutes !== null &&
        v.random_max_interval_minutes >= v.random_min_interval_minutes),
    {
      message: 'Randomized mode requires random_max_interval_minutes >= random_min_interval_minutes.',
      path: ['random_max_interval_minutes'],
    }
  );

export const RequestUploadUrlSchema = z.object({
  session_id: z.string().uuid(),
  device_id: z.string().uuid(),
  policy_version_id: z.string().uuid(),
  evidence_type: EvidenceTypeSchema,
  captured_at: z.string().datetime({ offset: true }),
  mime_type: z.enum(['image/webp', 'image/jpeg']),
});

export const ConfirmEvidenceUploadSchema = z.object({
  evidence_id: z.string().uuid(),
  upload_status: z.enum(['uploaded', 'failed', 'skipped']),
  failure_reason: z.string().trim().max(240).nullable().optional(),
});

export const GetEvidenceViewUrlSchema = z.object({
  evidence_id: z.string().uuid(),
  action: z.enum(['view', 'download']).default('view'),
});

export const SensitivePauseSchema = z.object({
  minutes: z.union([z.literal(5), z.literal(10), z.literal(15)]),
  reason: z.string().trim().min(2).max(160),
});

export const DisplayIdSchema = z.string().trim().min(1).max(128);
export const AcknowledgeNoticeArgsSchema = z.object({
  policy_version_id: z.string().uuid(),
  notice_version: z.string().trim().min(1).max(40),
});

// Stage 4: Consent-Gated Still-Image Webcam Verification & Manual Review
export const WebcamConsentActionSchema = z.enum(['accept', 'decline', 'withdraw']);
export const OsCameraPermissionSchema = z.enum([
  'granted',
  'denied',
  'not-determined',
  'unavailable',
]);

export const SubmitVerificationReviewSchema = z
  .object({
    evidence_id: z.string().uuid(),
    status: z.enum(['verified', 'not_clear', 'not_available', 'employee_disputed']),
    reason: z.string().trim().max(500).nullable().optional(),
  })
  .refine(
    (v) =>
      (v.status !== 'not_clear' && v.status !== 'employee_disputed') ||
      (typeof v.reason === 'string' && v.reason.trim().length > 0),
    {
      message: 'A reason is required when marking Not Clear or submitting a dispute.',
      path: ['reason'],
    }
  );

export const WebcamSnapshotBase64Schema = z
  .string()
  .min(32)
  .max(4 * 1024 * 1024);

// Stage 5: Timesheets, Correction Requests & MVP CSV Reports
export const CorrectionRequestTypeSchema = z.enum(CORRECTION_REQUEST_TYPES);
export const MvpReportTypeSchema = z.enum(MVP_REPORT_TYPES);

export const CreateCorrectionRequestSchema = z.object({
  session_id: z.string().uuid().nullable().optional(),
  timesheet_id: z.string().uuid().nullable().optional(),
  request_type: CorrectionRequestTypeSchema,
  requested_payload: z
    .record(z.unknown())
    .refine((obj) => JSON.stringify(obj).length <= 4096, 'Payload too large'),
  reason: z.string().trim().min(4, 'Provide a clear explanation.').max(1000),
});

export const ReconcileTimesheetActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('submit'),
    period_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    period_end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  z.object({
    action: z.literal('approve'),
    timesheet_id: z.string().uuid(),
    review_note: z.string().trim().max(500).nullable().optional(),
  }),
  z.object({
    action: z.literal('reject'),
    timesheet_id: z.string().uuid(),
    review_note: z.string().trim().min(3, 'Rejection requires a note.').max(500),
  }),
  z.object({
    action: z.literal('approve_correction'),
    correction_id: z.string().uuid(),
    adjustment_delta_seconds: z.number().int().min(-86400).max(86400),
    resolved_clock_out_at: z.string().datetime({ offset: true }).nullable().optional(),
    review_note: z.string().trim().min(2).max(500),
  }),
  z.object({
    action: z.literal('reject_correction'),
    correction_id: z.string().uuid(),
    review_note: z.string().trim().min(3).max(500),
  }),
]);

export const ExportReportRequestSchema = z.object({
  report_type: MvpReportTypeSchema,
  period_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  period_end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  team_id: z.string().uuid().nullable().optional(),
  timezone: z.string().trim().min(3).max(64).default('Asia/Karachi'),
});

export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const parse = (v: string) =>
    v
      .split('-')[0]!
      .split('.')
      .slice(0, 3)
      .map((part) => Number.parseInt(part, 10) || 0);
  const [aMaj = 0, aMin = 0, aPatch = 0] = parse(a);
  const [bMaj = 0, bMin = 0, bPatch = 0] = parse(b);
  if (aMaj !== bMaj) return aMaj < bMaj ? -1 : 1;
  if (aMin !== bMin) return aMin < bMin ? -1 : 1;
  if (aPatch !== bPatch) return aPatch < bPatch ? -1 : 1;
  return 0;
}

export function assertSafeClientSupabaseKey(anonKey: string): void {
  const trimmed = anonKey.trim();
  if (!trimmed) {
    throw new Error('Supabase anon/publishable key is missing.');
  }
  if (trimmed.startsWith('sb_secret_')) {
    throw new Error('Forbidden: Supabase secret key must never be used in client applications.');
  }
  const parts = trimmed.split('.');
  if (parts.length === 3 && parts[1]) {
    try {
      const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized.padEnd(
        normalized.length + ((4 - (normalized.length % 4)) % 4),
        '='
      );
      const json = globalThis.atob(padded);
      const payload = JSON.parse(json) as { role?: string };
      if (payload.role === 'service_role') {
        throw new Error('Forbidden: Supabase service_role JWT detected in client configuration.');
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Forbidden:')) {
        throw err;
      }
    }
  }
}

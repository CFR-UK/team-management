-- Development-only seed data (zero production credentials).
INSERT INTO public.organizations (
  id,
  name,
  timezone,
  min_supported_desktop_version
)
VALUES (
  '00000000-0000-4000-8000-000000000001',
  'Workforce Tracker (Dev)',
  'Asia/Karachi',
  '0.1.0'
)
ON CONFLICT DO NOTHING;

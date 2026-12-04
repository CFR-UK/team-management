import { Alert, Button, Card, TextField } from '@wfm/ui';
import { SignInCredentialsSchema } from '@wfm/validation';
import React, { useState } from 'react';
import { useAuth } from '../app/AuthContext.js';

export function SignInPage() {
  const { signIn, error, configured } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setValidationError(null);
    const parsed = SignInCredentialsSchema.safeParse({ email, password });
    if (!parsed.success) {
      setValidationError(parsed.error.issues[0]?.message ?? 'Invalid credentials');
      return;
    }
    setSubmitting(true);
    try {
      await signIn(parsed.data.email, parsed.data.password);
    } catch {
      // error is captured in AuthContext
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
      }}
    >
      <div style={{ width: '100%', maxWidth: '420px' }}>
        <Card
          title="Workforce Tracker — Admin Dashboard"
          subtitle="Sign in with your Super Admin, Admin, or Team Lead account."
        >
          {!configured && (
            <div style={{ marginBottom: '14px' }}>
              <Alert tone="warning" title="Environment Not Configured">
                Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in{' '}
                <code>.env.local</code> to connect to your development Supabase project.
              </Alert>
            </div>
          )}

          {(validationError || error) && (
            <div style={{ marginBottom: '14px' }}>
              <Alert tone="danger">{validationError ?? error}</Alert>
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
          >
            <TextField
              id="admin-email"
              label="Work Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@company.com"
              autoComplete="email"
              required
            />
            <TextField
              id="admin-password"
              label="Password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete="current-password"
              required
            />
            <Button type="submit" disabled={!configured || submitting}>
              {submitting ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>
        </Card>
      </div>
    </main>
  );
}

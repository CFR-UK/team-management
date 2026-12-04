import type { AdminGrant, Organization, Profile } from '@wfm/shared-types';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase.js';

interface AuthState {
  loading: boolean;
  configured: boolean;
  profile: Profile | null;
  grants: AdminGrant[];
  organization: Organization | null;
  error: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const configured = isSupabaseConfigured();
  const [loading, setLoading] = useState(configured);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [grants, setGrants] = useState<AdminGrant[]>([]);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadUserContext() {
    if (!configured) {
      setLoading(false);
      return;
    }
    const supabase = getSupabaseClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      setProfile(null);
      setGrants([]);
      setOrganization(null);
      setLoading(false);
      return;
    }

    const [{ data: prof, error: profErr }, { data: grantRows }, { data: orgRow }] =
      await Promise.all([
        supabase.from('profiles').select('*').eq('id', session.user.id).single(),
        supabase.from('admin_grants').select('*').eq('user_id', session.user.id).is('revoked_at', null),
        supabase.from('organizations').select('*').limit(1).maybeSingle(),
      ]);

    if (profErr || !prof) {
      setError(profErr?.message ?? 'Failed to load profile');
      setProfile(null);
    } else {
      setProfile(prof as Profile);
      setGrants((grantRows ?? []) as AdminGrant[]);
      setOrganization((orgRow as Organization | null) ?? null);
      setError(null);
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadUserContext();
    if (!configured) return;
    const supabase = getSupabaseClient();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => {
      void loadUserContext();
    });
    return () => subscription.unsubscribe();
  }, [configured]);

  async function signIn(email: string, password: string) {
    setError(null);
    const supabase = getSupabaseClient();
    const { error: signInErr } = await supabase.auth.signInWithPassword({ email, password });
    if (signInErr) {
      setError(signInErr.message);
      throw signInErr;
    }
    await loadUserContext();
  }

  async function signOut() {
    if (!configured) return;
    const supabase = getSupabaseClient();
    await supabase.auth.signOut();
    setProfile(null);
    setGrants([]);
  }

  return (
    <AuthContext.Provider
      value={{
        loading,
        configured,
        profile,
        grants,
        organization,
        error,
        signIn,
        signOut,
        refreshProfile: loadUserContext,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

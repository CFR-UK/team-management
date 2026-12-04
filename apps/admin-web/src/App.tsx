import React from 'react';
import { AuthProvider, useAuth } from './app/AuthContext.js';
import { DashboardShell } from './features/DashboardShell.js';
import { SignInPage } from './features/SignInPage.js';

function AppRoot() {
  const { loading, profile } = useAuth();
  if (loading) {
    return (
      <main style={{ padding: '48px', textAlign: 'center', color: '#64748b' }}>
        Verifying session...
      </main>
    );
  }
  return profile ? <DashboardShell /> : <SignInPage />;
}

export function App() {
  return (
    <AuthProvider>
      <AppRoot />
    </AuthProvider>
  );
}

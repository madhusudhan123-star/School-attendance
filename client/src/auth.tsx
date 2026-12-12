import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { apiRequest } from './api';

export interface SessionUser {
  id: number;
  name: string;
  email: string;
  role: 'teacher' | 'principal';
}

export interface SchoolInfo {
  id: number;
  name: string;
  code: string;
}

interface AuthContextValue {
  user: SessionUser | null;
  school: SchoolInfo | null;
  csrfToken: string;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [school, setSchool] = useState<SchoolInfo | null>(null);
  const [csrfToken, setCsrfToken] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const csrf = await apiRequest<{ csrfToken: string }>('/auth/csrf');
        if (!active) return;
        setCsrfToken(csrf.csrfToken);
        try {
          const session = await apiRequest<{ user: SessionUser; school: SchoolInfo }>('/auth/me');
          if (!active) return;
          setUser(session.user);
          setSchool(session.school);
        } catch {
          // A 401 response means the visitor simply has no active session.
        }
      } catch {
        // The login page will display even if the API is temporarily unavailable.
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    user, school, csrfToken, loading,
    login: async (email, password) => {
      const result = await apiRequest<{ user: SessionUser; school: SchoolInfo }>('/auth/login', {
        method: 'POST', body: JSON.stringify({ email, password, csrfToken })
      });
      setUser(result.user);
      setSchool(result.school);
      const refreshed = await apiRequest<{ csrfToken: string }>('/auth/csrf');
      setCsrfToken(refreshed.csrfToken);
    },
    logout: async () => {
      await apiRequest('/auth/logout', { method: 'POST', body: JSON.stringify({ csrfToken }) });
      setUser(null);
      setSchool(null);
      const refreshed = await apiRequest<{ csrfToken: string }>('/auth/csrf');
      setCsrfToken(refreshed.csrfToken);
    }
  }), [user, school, csrfToken, loading]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider.');
  return context;
}

'use client';

import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { isAuthenticated, fetchUser, setAuthToken, clearAuth, getAuthToken } from '@/lib/api';

export interface AuthUser {
  id: string;
  email?: string;
  name?: string;
  avatar?: string;
  walletAddress?: string;
  authProvider?: string;
}

interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
  login: (token: string) => void;
  logout: () => void;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const loadUser = useCallback(async () => {
    if (!isAuthenticated()) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const u = await fetchUser();
      setUser(u);
    } catch {
      setUser(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => { loadUser(); }, [loadUser]);

  /* Check for token in URL (OAuth callback) */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get('token');
    if (t) {
      setAuthToken(t);
      window.history.replaceState({}, '', window.location.pathname);
      loadUser();
    }
  }, [loadUser]);

  /* Listen for auth changes */
  useEffect(() => {
    const handler = () => {
      if (!getAuthToken()) { setUser(null); }
    };
    window.addEventListener('auth-changed', handler);
    return () => window.removeEventListener('auth-changed', handler);
  }, []);

  const login = useCallback((token: string) => {
    setAuthToken(token);
    loadUser();
  }, [loadUser]);

  const logout = useCallback(() => {
    clearAuth();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, isAuthenticated: !!user }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

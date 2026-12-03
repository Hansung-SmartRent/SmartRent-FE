import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createSeed, SEED_VERSION } from '../data/seed';
import { client, configureSession } from '../api/client';
import policy from './policy';

const STORE_KEY = '@smartrent/demo/v3';
const Context = createContext(null);
const signedOut = { session: null, user: null, accessToken: null, refreshToken: null, accessTokenExpiresIn: null, accessTokenExpiresAt: null, pushToken: null };
const fresh = () => ({ ...createSeed(), ...signedOut });
const screenUser = user => user ? ({ ...user, role: user.role?.toLowerCase(), approval: user.approval?.toLowerCase(),
  suspendedUntil: user.suspension?.until, suspendedUntilReturn: user.suspension?.untilReturn }) : null;
const restore = saved => {
  const next = saved?.seedVersion === SEED_VERSION ? saved : fresh();
  if (!saved?.accessToken || !saved?.refreshToken || !saved?.user) return { ...next, ...signedOut };
  return { ...next, users: [...next.users.filter(user => user.id !== saved.user.id), screenUser(saved.user)],
    user: saved.user, session: saved.user.id, accessToken: saved.accessToken,
    refreshToken: saved.refreshToken, accessTokenExpiresIn: saved.accessTokenExpiresIn,
    accessTokenExpiresAt: saved.accessTokenExpiresAt || 0, pushToken: saved.pushToken || null };
};

export const useApp = () => useContext(Context);
export function AppProvider({ children }) {
  const [state, setState] = useState(null);
  const stateRef = useRef(null);
  const [error, setError] = useState('');
  const update = useCallback(fn => {
    const next = fn(stateRef.current);
    stateRef.current = next;
    setState(next);
  }, []);
  useEffect(() => {
    let alive = true;
    configureSession({
      get: () => stateRef.current,
      save: session => update(previous => ({ ...previous, ...session, session: session.user.id,
        users: [...previous.users.filter(user => user.id !== session.user.id), screenUser(session.user)] })),
      clear: () => update(previous => ({ ...previous, ...signedOut })),
    });
    AsyncStorage.getItem(STORE_KEY).then(raw => {
      if (alive) update(() => raw ? restore(JSON.parse(raw)) : fresh());
    }).catch(() => { if (alive) update(fresh); });
    return () => { alive = false; configureSession(null); };
  }, [update]);
  useEffect(() => {
    if (state) AsyncStorage.setItem(STORE_KEY, JSON.stringify(state)).catch(() => setError('기기 저장에 실패했습니다.'));
  }, [state]);
  useEffect(() => {
    const timer = setInterval(() => update(previous => previous ? policy.reconcile(previous) : previous), 5000);
    return () => clearInterval(timer);
  }, [update]);
  const run = useCallback(fn => {
    try { update(fn); setError(''); } catch (e) { setError(e.message || '처리하지 못했습니다.'); }
  }, [update]);
  const clearError = useCallback(() => setError(''), []);
  const reset = useCallback(() => { client.invalidate(); update(fresh); setError(''); }, [update]);
  const value = useMemo(() => ({ state, error, clearError, run, reset, policy,
    currentUser: state?.accessToken && state?.user ? screenUser(state.user) : null,
    login: client.login, logout: client.logout }), [state, error, clearError, run, reset]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

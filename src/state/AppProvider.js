import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { createSeed, SEED_VERSION } from '../data/seed';
import { client, configureSession } from '../api/client';
import { accountApi } from '../api/accountApi';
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

const supportsPush = Platform.OS === 'android' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

function useAndroidPush(accountId, stateRef, update) {
  const permission = useRef(null);
  const pending = useRef(Promise.resolve());
  const signingOut = useRef(false);
  useEffect(() => {
    if (!supportsPush) return;
    signingOut.current = false;
    let active = true;
    let registered;
    let queued;
    let tokenRevision = 0;
    let notificationSubscription;
    let foregroundSubscription;

    const register = ({ type, data }) => {
      if (!active || signingOut.current || type !== 'android' || typeof data !== 'string' || !data || data === queued) return;
      queued = data;
      pending.current = pending.current.then(async () => {
        if (!active || signingOut.current || stateRef.current?.user?.id !== accountId || registered === data) return;
        await accountApi.registerPushToken(data);
        registered = data;
        update(state => state?.accessToken && state.user?.id === accountId ? { ...state, pushToken: data } : state);
        if (__DEV__) console.info('[SmartRent] Android push token registered');
      }).catch(() => {
        if (__DEV__) console.warn('[SmartRent] Android push token registration failed');
      }).finally(() => { if (queued === data) queued = undefined; });
    };

    const start = async () => {
      const notifications = await import('expo-notifications');
      permission.current ??= (async () => {
        notifications.setNotificationHandler({ handleNotification: async () => ({
          shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false,
        }) });
        await notifications.setNotificationChannelAsync('default', { name: 'SmartRent 알림', importance: notifications.AndroidImportance.DEFAULT });
        const current = await notifications.getPermissionsAsync();
        if (!current.granted && current.canAskAgain) await notifications.requestPermissionsAsync();
      })().catch(error => { permission.current = null; throw error; });
      await permission.current;
      if (!active || accountId == null) return;

      const sync = async () => {
        const revision = tokenRevision;
        try {
          if (!(await notifications.getPermissionsAsync()).granted) return;
          const token = await notifications.getDevicePushTokenAsync();
          if (revision === tokenRevision) register(token);
        } catch {
          if (active && __DEV__) console.warn('[SmartRent] Android device push token unavailable');
        }
      };
      notificationSubscription = notifications.addPushTokenListener(token => {
        const revision = ++tokenRevision;
        notifications.getPermissionsAsync().then(result => {
          if (result.granted && revision === tokenRevision) register(token);
        }).catch(() => {});
      });
      foregroundSubscription = AppState.addEventListener('change', next => { if (next === 'active') void sync(); });
      void sync();
    };
    start().catch(() => { if (active && __DEV__) console.warn('[SmartRent] Android notification setup failed'); });
    return () => {
      active = false;
      notificationSubscription?.remove();
      foregroundSubscription?.remove();
    };
  }, [accountId, stateRef, update]);

  return useCallback(async () => {
    signingOut.current = true;
    await pending.current;
    await client.logout();
  }, []);
}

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
  const logout = useAndroidPush(state?.accessToken ? state.user?.id : null, stateRef, update);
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
    login: client.login, logout }), [state, error, clearError, run, reset, logout]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

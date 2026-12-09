import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { createSeed, SEED_VERSION } from '../data/seed';
import { client, configureServerUrl, configureSession } from '../api/client';
import { defaultSchool, findSchool } from '../data/schools';
import { accountApi, notifyPushReceived } from '../api/accountApi';
import policy from './policy';

const STORE_KEY = '@smartrent/demo/v3';
// 고른 학교는 로그인 정보와 따로 저장한다(로그아웃·데이터 초기화에도 남는다)
const SCHOOL_KEY = '@smartrent/school';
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
    let receivedSubscription;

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
        await notifications.setNotificationChannelAsync('default', { name: 'SmartRent 알림', importance: notifications.AndroidImportance.HIGH });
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
      receivedSubscription = notifications.addNotificationReceivedListener(() => notifyPushReceived());
      void sync();
    };
    start().catch(() => { if (active && __DEV__) console.warn('[SmartRent] Android notification setup failed'); });
    return () => {
      active = false;
      notificationSubscription?.remove();
      foregroundSubscription?.remove();
      receivedSubscription?.remove();
    };
  }, [accountId, stateRef, update]);

  return useCallback(async () => {
    signingOut.current = true;
    // 알림 토큰 등록이 끝나길 기다리되 2초가 넘으면 그냥 로그아웃한다(등록이 멈추면 로그아웃 버튼이 영영 안 먹던 문제)
    await Promise.race([pending.current, new Promise(resolve => setTimeout(resolve, 2000))]);
    await client.logout();
  }, []);
}

export const useApp = () => useContext(Context);
export function AppProvider({ children }) {
  const [state, setState] = useState(null);
  const stateRef = useRef(null);
  const [error, setError] = useState('');
  const [school, setSchool] = useState(null);
  const schoolRef = useRef(null);
  const applySchool = useCallback(next => {
    schoolRef.current = next;
    policy.setSchoolDomains(next?.emailDomains);
    setSchool(next);
  }, []);
  // 학교를 고르면 기기에 저장하고 그 학교의 서버·이메일 규칙으로 바꾼다. 준비 중인 학교는 false
  const selectSchool = useCallback(async id => {
    const next = findSchool(id);
    if (!next) return false;
    await AsyncStorage.setItem(SCHOOL_KEY, next.id).catch(() => setError('기기 저장에 실패했습니다.'));
    applySchool(next);
    return true;
  }, [applySchool]);
  const update = useCallback(fn => {
    const next = fn(stateRef.current);
    stateRef.current = next;
    setState(next);
  }, []);
  const logout = useAndroidPush(state?.accessToken ? state.user?.id : null, stateRef, update);
  // 로그아웃하면 이 기기에 저장한 도우미 대화도 지운다(같은 폰을 다른 학생이 쓰는 경우)
  const logoutAndForget = useCallback(async () => { const uid = stateRef.current?.user?.id; if (uid) await AsyncStorage.removeItem(`assistant:${uid}`).catch(() => {}); return logout(); }, [logout]);
  useEffect(() => {
    let alive = true;
    configureSession({
      get: () => stateRef.current,
      save: session => update(previous => ({ ...previous, ...session, session: session.user.id,
        users: [...previous.users.filter(user => user.id !== session.user.id), screenUser(session.user)] })),
      clear: () => update(previous => ({ ...previous, ...signedOut })),
    });
    configureServerUrl(() => schoolRef.current?.serverUrl);
    // 학교를 먼저 읽고 나서 화면을 연다(첫 화면이 학교 선택인지 로그인인지가 여기서 정해진다)
    Promise.all([AsyncStorage.getItem(STORE_KEY), AsyncStorage.getItem(SCHOOL_KEY).catch(() => null)]).then(([raw, schoolId]) => {
      if (!alive) return;
      let restored;
      try { restored = raw ? restore(JSON.parse(raw)) : fresh(); } catch { restored = fresh(); }
      let saved = findSchool(schoolId);
      // 학교 선택이 생기기 전에 로그인해 둔 기기는 쓰던 학교로 이어 간다
      if (!saved && restored.accessToken) {
        saved = defaultSchool();
        if (saved) AsyncStorage.setItem(SCHOOL_KEY, saved.id).catch(() => {});
      }
      applySchool(saved);
      update(() => restored);
    }).catch(() => { if (alive) update(fresh); });
    return () => { alive = false; configureSession(null); configureServerUrl(null); };
  }, [update, applySchool]);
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
  const value = useMemo(() => ({ state, error, clearError, run, reset, policy, school, selectSchool,
    currentUser: state?.accessToken && state?.user ? screenUser(state.user) : null,
    login: client.login, logout: logoutAndForget }), [state, error, clearError, run, reset, logoutAndForget, school, selectSchool]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

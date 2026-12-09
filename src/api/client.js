export const BASE_URL = 'https://hansung-smartrent.duckdns.org';

export function createApiClient({ getSession, saveSession, clearSession, fetchImpl = (...args) => fetch(...args), now = Date.now, getBaseUrl = () => BASE_URL }) {
  let refreshing = null;
  let generation = 0;

  async function send(path, { method = 'GET', body, params } = {}, token) {
    // 고른 학교의 서버로 보낸다. 학교를 고르기 전이면 기본 주소
    const url = new URL(`${getBaseUrl() || BASE_URL}${path}`);
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') url.searchParams.append(key, String(value));
    });
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const form = typeof FormData !== 'undefined' && body instanceof FormData;
    if (body !== undefined && !form) headers['Content-Type'] = 'application/json';
    let response;
    // 서버가 답을 안 하면 요청이 끝없이 걸려 화면이 멈춘 듯 보인다. 30초가 지나면 연결 실패로 끝낸다
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 30000) : null;
    try {
      response = await fetchImpl(url.toString(), {
        method, headers, body: body === undefined ? undefined : form ? body : JSON.stringify(body),
        ...(controller ? { signal: controller.signal } : {}),
      });
    } catch (cause) {
      // 인터넷이 끊기면 fetch가 영어 문장(Network request failed)을 던진다. 화면에는 한국어로 보인다
      const error = new Error('서버에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.');
      error.cause = cause;
      error.network = true;
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
    }
    const json = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok || json?.success === false) {
      const error = new Error(json?.message || `요청에 실패했습니다. (${response.status})`);
      error.status = response.status;
      error.errorCode = json?.errorCode;
      throw error;
    }
    return json?.data !== undefined ? json.data : json;
  }

  function tokens(data) {
    if (!data?.accessToken || !data?.refreshToken || !data?.user || !Number.isFinite(data.accessTokenExpiresIn)) {
      throw new Error('로그인 응답을 확인할 수 없습니다. 다시 로그인해 주세요.');
    }
    return { accessToken: data.accessToken, refreshToken: data.refreshToken, user: data.user,
      accessTokenExpiresIn: data.accessTokenExpiresIn, accessTokenExpiresAt: now() + data.accessTokenExpiresIn * 1000 };
  }

  function invalidate() {
    generation += 1;
    refreshing = null;
    clearSession();
  }

  function refresh() {
    if (refreshing) return refreshing;
    const version = generation;
    const refreshToken = getSession()?.refreshToken;
    const pending = (async () => {
      try {
        if (!refreshToken) { const error = new Error('다시 로그인해 주세요.'); error.status = 401; throw error; }
        const data = await send('/api/v1/auth/token/refresh', { method: 'POST', body: { refreshToken } });
        if (version !== generation) throw new Error('로그인 상태가 변경되었습니다.');
        const session = tokens(data);
        saveSession(session);
        return session.accessToken;
      } catch (error) {
        // 서버가 갱신 토큰을 거절한 경우(401·400)에만 로그아웃한다. 인터넷 끊김·서버 오류(5xx)면 로그인을 유지하고 다음 요청 때 다시 갱신한다
        if (version === generation && (error.status === 401 || error.status === 400)) invalidate();
        throw error;
      }
    })();
    refreshing = pending;
    pending.finally(() => { if (refreshing === pending) refreshing = null; }).catch(() => {});
    return pending;
  }

  async function request(path, options = {}) {
    if (options.auth === false) return send(path, options);
    const version = generation;
    let session = getSession();
    // 화면은 로그인 상태인데 저장된 토큰이 없으면, 오류만 쌓이지 않게 로그인을 지워 로그인 화면으로 보낸다
    if (!session?.accessToken) { if (session?.user) invalidate(); const error = new Error('다시 로그인해 주세요.'); error.status = 401; throw error; }
    let token = session.accessToken;
    if (session.accessTokenExpiresAt <= now()) token = await refresh();
    if (version !== generation) throw new Error('로그인 상태가 변경되었습니다.');
    const execute = () => send(path, { ...options, body: typeof options.body === 'function' ? options.body(getSession()) : options.body }, token);
    try {
      return await execute();
    } catch (error) {
      if (error.status !== 401 || version !== generation) throw error;
      session = getSession();
      token = session?.accessToken && session.accessToken !== token ? session.accessToken : await refresh();
      if (version !== generation) throw new Error('로그인 상태가 변경되었습니다.');
      try {
        return await execute();
      } catch (retryError) {
        if (retryError.status === 401 && version === generation) invalidate();
        throw retryError;
      }
    }
  }

  async function authenticate(path, body) {
    const version = ++generation;
    refreshing = null;
    const data = await send(path, { method: 'POST', body });
    if (version !== generation) throw new Error('로그인 상태가 변경되었습니다.');
    saveSession(tokens(data));
  }

  const login = (email, password) => authenticate('/api/v1/auth/login', { email, password });
  const signupStaff = credentials => authenticate('/api/v1/auth/signup/staff', credentials);

  async function logout() {
    const version = generation;
    try {
      // 서버에 로그아웃을 알리되 3초 안에 답이 없으면 기다리지 않고 이 기기 로그인을 지운다(서버가 안 받아도 로그아웃 버튼은 항상 동작)
      if (getSession()?.refreshToken) await Promise.race([
        request('/api/v1/auth/logout', {
          method: 'POST', body: session => ({ refreshToken: session.refreshToken, ...(session.pushToken ? { pushToken: session.pushToken } : {}) }),
        }).catch(() => {}),
        new Promise(resolve => setTimeout(resolve, 3000)),
      ]);
    } finally {
      if (version === generation) invalidate();
    }
  }

  async function signup(credentials, submitStudentId) {
    const version = ++generation;
    refreshing = null;
    const data = await send('/api/v1/auth/signup', { method: 'POST', body: credentials });
    if (version !== generation) throw new Error('로그인 상태가 변경되었습니다.');
    const session = tokens(data);
    let user;
    try {
      user = await submitStudentId((path, options) => send(path, options, session.accessToken));
    } finally {
      if (version === generation) saveSession({ ...session, user: user || session.user });
    }
  }

  return { request, login, logout, invalidate, signup, signupStaff, refresh };
}

let sessionStore;
export function configureSession(store) { sessionStore = store; }
// 고른 학교의 서버 주소(src/data/schools.js). AppProvider가 학교를 읽어 알려 준다
let serverUrlSource;
export function configureServerUrl(source) { serverUrlSource = source; }
export const serverUrl = () => serverUrlSource?.() || BASE_URL;
export const client = createApiClient({
  getBaseUrl: serverUrl,
  getSession: () => sessionStore?.get(),
  saveSession: session => sessionStore?.save(session),
  clearSession: () => sessionStore?.clear(),
});
export const request = (...args) => client.request(...args);

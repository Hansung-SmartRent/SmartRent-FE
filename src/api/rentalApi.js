import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { File } from 'expo-file-system';

import { request as clientRequest } from './client';

// AdminScreens의 getToken과 같은 규칙(state.accessToken). 없으면 null → 화면은 예시 데이터로 동작한다.
export const getToken = (state, currentUser) =>
  state?.accessToken || state?.token || currentUser?.accessToken || currentUser?.token || null;

async function request(path, { token, ...options } = {}) {
  try {
    return await clientRequest(`/api/v1${path}`, options);
  } catch (error) {
    error.code = error.errorCode || error.code;
    error.message = ERROR_TEXT[error.code] || error.message;
    throw error;
  }
}

// 서버 오류 코드 → 화면에 보여 줄 문장. 여기에 없는 코드는 서버가 준 message를 그대로 쓴다.
const ERROR_TEXT = {
  NO_CAPACITY: '남은 수량이 없습니다. 다른 시간을 골라 주세요.',
  SAME_KIND_ACTIVE: '같은 종류의 대여가 이미 진행 중입니다.',
  LATE_RENTAL_EXISTS: '연체 중인 대여가 있어 새로 예약할 수 없습니다.',
  NOT_APPROVED: '학생증 승인 후에 예약할 수 있습니다.',
  UNAUTHORIZED: '로그인이 만료되었습니다. 다시 로그인해 주세요.',
};

export const rentalApi = {
  getModels: (token, params) => request('/models', { token, params }),
  getUnitByCode: (token, code) => request(`/units/by-code/${encodeURIComponent(code)}`, { token }),
  recommend: (token, purpose, history = []) => request('/recommendations', { method: 'POST', token, body: history.length ? { purpose, history } : { purpose } }),
  recognizePhoto: async (token, image) => {
    const form = new FormData();
    if (Platform.OS === 'web') {
      const file = image.file || await (await fetch(image.uri)).blob();
      form.append('image', file, image.fileName || file.name || (image.mimeType === 'image/png' ? 'image.png' : 'image.jpg'));
    } else {
      const file = new File(image.uri);
      form.append('image', file, image.fileName || (image.mimeType === 'image/png' ? 'image.png' : 'image.jpg'));
    }
    return request('/models/recognition', { method: 'POST', token, body: form });
  },
  getModel: (token, id) => request(`/models/${id}`, { token }),
  getAvailability: (token, id, date) => request(`/models/${id}/availability`, { token, params: { date } }),
  getHolidays: (token, from, to) => request('/holidays', { token, params: { from, to } }),
  createReservation: (token, body) => request('/reservations', { method: 'POST', token, body }),
  getMyRentals: (token, group) => request('/rentals/me', { token, params: { group } }),
  getRental: (token, id) => request(`/rentals/${id}`, { token }),
  cancelRental: (token, id) => request(`/rentals/${id}/cancel`, { method: 'POST', token }),
  getExtensionOptions: (token, id) => request(`/rentals/${id}/extension-options`, { token }),
  extendRental: (token, id, newEnd) => request(`/rentals/${id}/extend`, { method: 'POST', token, body: { newEnd } }),
  reportDamage: (token, id, note) => request(`/rentals/${id}/damage-report`, { method: 'POST', token, body: { note } }),
};

// ---- 시각: 서버는 +09:00 형식(예: 2026-10-07T10:00:00+09:00)으로 주고받는다. 기기 시간대와 무관하게 한국 시각으로 만든다.
const pad = n => String(n).padStart(2, '0');
export function toKst(value) {
  const d = new Date(new Date(value).getTime() + 9 * 3600000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+09:00`;
}
// 달력에서 고른 날(기기 시간대 기준 Date) → YYYY-MM-DD
export const dateParam = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// ---- 서버 데이터를 화면이 쓰는 모양(예시 데이터와 같은 필드)으로 바꾼다. 화면 코드를 최소로 고치기 위한 어댑터.
export function toLocalModel(m) {
  const normal = Number(m.normalUnits ?? 0);
  return {
    id: m.id,
    category: m.category,
    name: m.name,
    manufacturer: m.manufacturer || '',
    purchaseYear: m.purchaseYear || '',
    purpose: m.purpose || '',
    rentalType: m.rentalType === 'LONG_TERM' ? '장기' : '일반',
    multiDay: !!m.multiDay,
    maxRentalDays: m.maxRentalDays ?? null,
    maxRentalMinutes: m.maxRentalMinutes ?? null,
    carryOut: !!m.carryOut,
    location: m.location || '',
    contact: m.contact || '',
    spec: m.spec || '',
    operatingTime: m.todayHours ? `${m.todayHours.open}~${m.todayHours.close}` : '',
    todayHours: m.todayHours || null,
    thumbnailUrl: m.thumbnailUrl || null,
    imageUrl: (Array.isArray(m.imageUrls) && m.imageUrls[0]) || m.thumbnailUrl || null,
    intervalMinutes: m.intervalMinutes ?? 60,
    guide: m.guide || '',
    quantity: normal,
    normalUnits: normal,
    // 서버는 개별 기기 목록을 학생에게 주지 않는다. 화면이 '정상 N대'를 세므로 개수만 맞춘 자리표시자를 둔다.
    units: Array.from({ length: normal }, (_, i) => ({ id: `${m.id}-${i + 1}`, name: m.name, condition: 'NORMAL' })),
    availableNow: Number(m.availableNow ?? 0),
    source: m.source === 'EXAMPLE' ? 'demo' : 'csv',
    fromServer: true,
  };
}

export function toLocalBooking(r, userId) {
  return {
    id: r.id,
    applicationId: r.applicationId,
    modelId: r.modelId,
    userId,
    student: r.student || null,
    status: r.status,
    start: r.startAt,
    end: r.endAt,
    unitId: r.unit?.code || null,
    pickedAt: r.pickedAt,
    returnedAt: r.returnedAt,
    extended: !!r.extended,
    brokenReported: !!r.brokenReported,
    brokenNote: r.brokenNote,
    returnRequired: !!r.returnRequired,
    returnCondition: r.returnCondition,
    damageDiscoveredAt: r.damageDiscoveredAt,
    cancelReason: r.cancelReason,
    canCancel: !!r.canCancel,
    canExtend: !!r.canExtend,
    createdAt: r.startAt,
    source: r.source === 'WALK_IN' ? 'walkin' : 'reservation',
    modelName: r.modelName,
    rentalType: r.rentalType === 'LONG_TERM' ? '장기' : '일반',
    fromServer: true,
  };
}

// 서버에서 불러오는 훅 공통 틀. enabled=false(토큰 없음)면 아무것도 호출하지 않는다.
// 응답은 그 응답을 부른 조건(deps)과 함께 기억한다. 조건이 바뀌면(예: 예약 화면에서 날짜를 바꿈) 새 응답이 올 때까지
// 이전 조건의 응답을 돌려주지 않는다(keepPrevious면 검색 목록처럼 새 응답이 올 때까지 이전 목록을 유지). 같은 조건으로 다시 부를 때(reload)는 새 응답이 올 때까지 이전 응답을 그대로 보여 준다
export function useRemote(enabled, load, deps, { keepPrevious = false } = {}) {
  const key = JSON.stringify(deps);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(!!enabled);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!enabled) { setResult(null); setError(null); setLoading(false); return undefined; }
    let alive = true;
    setLoading(true); setError(null);
    load().then(v => { if (alive) { setResult({ key, value: v }); setLoading(false); } })
      .catch(e => { if (alive) { setError(e.message); setLoading(false); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, nonce, ...deps]);
  const reload = useCallback(() => setNonce(n => n + 1), []);
  const data = result && (keepPrevious || result.key === key) ? result.value : null;
  return { data, error, loading: loading || (!!enabled && !data && !error), reload };
}

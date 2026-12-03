import { Platform } from 'react-native';
import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { client, request } from './client';

const api = '/api/v1';
const me = '/users/me';
const get = (path, params) => request(api + path, { params });
const send = (method, path, body, auth = true) => request(api + path, { method, body, auth });

async function imageForm(image, fields = {}) {
  const form = new FormData();
  Object.entries(fields).forEach(([name, value]) => form.append(name, value));
  const uri = typeof image === 'string' ? image : image.uri;
  if (Platform.OS === 'web') {
    const file = image.file || await (await fetch(uri)).blob();
    form.append('image', file, file.name || (file.type === 'image/png' ? 'image.png' : 'image.jpg'));
  } else {
    const type = image.mimeType || (/\.png$/i.test(uri) ? 'image/png' : 'image/jpeg');
    form.append('image', { uri, type, name: image.fileName || (type === 'image/png' ? 'image.png' : 'image.jpg') });
  }
  return form;
}

export const accountApi = {
  registerPushToken: token => send('PUT', me + '/push-token', { token, platform: 'ANDROID' }),
  emailCode: (email, purpose) => send('POST', '/auth/email-codes', { email, purpose }, purpose === 'EMAIL_CHANGE'),
  signup: (credentials, photo, fields) => client.signup(credentials, async sendWithToken =>
    sendWithToken(api + me + '/student-id', { method: 'POST', body: await imageForm(photo, fields) })),
  signupStaff: credentials => client.signupStaff(credentials),
  requestStaffApproval: () => send('POST', me + '/staff-request'),
  refreshSession: () => client.refresh(),
  resetPassword: body => send('POST', '/auth/password/reset', body, false),
  getMe: () => get(me),
  studentId: async (photo, fields) => send('POST', me + '/student-id', await imageForm(photo, fields)),
  profileImage: async photo => send('PUT', me + '/profile-image', await imageForm(photo)),
  deleteProfileImage: () => send('DELETE', me + '/profile-image'),
  withdraw: async () => { await send('DELETE', me); client.invalidate(); },
  changeEmail: body => send('PUT', me + '/email', body),
  changePassword: body => send('PUT', me + '/password', body),
  rentals: group => get('/rentals/me', { group }),
  notifications: (page = 0) => get('/notifications', { page, size: 20 }),
  read: id => send('POST', `/notifications/${id}/read`),
  readAll: () => send('POST', '/notifications/read-all'),
  settings: () => get(me + '/notification-settings'),
  changeSettings: dueEnabled => send('PUT', me + '/notification-settings', { dueEnabled }),
  warnings: () => get(me + '/warnings'),
  listRequests: type => get(`/${type}/me`),
  createRequest: (type, body) => send('POST', `/${type}`, body),
  holidays: (from, to) => get('/holidays', { from, to }),
  notices: () => get('/notices', { page: 0, size: 20 }),
};

export function apiError(error) {
  return [error.errorCode, error.message].filter(Boolean).join(' · ');
}

export function updateMe(run, user) {
  run(state => state.user?.id === user.id ? { ...state, user } : state);
}

export function screenProfile(user) {
  return { ...user, approval: user.approval?.toLowerCase(), role: user.role?.toLowerCase(), avatarUri: user.profileImageUrl };
}

export function useAccountQuery(load, accountId) {
  const [result, setResult] = useState(null);
  const [revision, setRevision] = useState(0);
  useFocusEffect(useCallback(() => {
    if (accountId == null) return;
    let active = true;
    load().then(data => {
      if (active) setResult({ accountId, load, data });
    }).catch(error => {
      if (active) setResult({ accountId, load, error: apiError(error) });
    });
    return () => { active = false; };
  }, [accountId, load, revision]));
  const current = result?.accountId === accountId && result?.load === load ? result : null;
  return { data: current?.data, error: current?.error, reload: () => { setResult(null); setRevision(value => value + 1); } };
}

export async function unreadNotifications() {
  let unread = 0;
  let page = 0;
  let result;
  do {
    result = await accountApi.notifications(page++);
    unread += result.items.filter(item => !item.read).length;
  } while (page < result.page.totalPages);
  return unread;
}

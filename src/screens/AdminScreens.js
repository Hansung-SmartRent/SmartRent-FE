import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Image, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { unreadNotifications } from '../api/accountApi';
import { adminApi } from '../api/adminApi';
import { serverUrl } from '../api/client';
import { toKst } from '../api/rentalApi';
import {
  Banner, BellButton, Button, Card, CheckRow, Chip, ClockField, Collapse,
  confirm, DateField, Empty, EquipmentImage, Field, formatDate, formatDay,
  formatTime, formatWhen, Lead, LinkRow, List, ListLine, MoreToggle, Pill,
  ScanSheet, Screen, Section, Segmented, SelectField, Sheet, statusLabel,
  statusTone, Text, TimeRangeField, Title,
} from '../design/components';
import { colors as c } from '../design/tokens';
import { useApp } from '../state/AppProvider';

const getToken = (state, currentUser) =>
  state?.accessToken || state?.token || currentUser?.accessToken || currentUser?.token || null;

const asList = (data) =>
  Array.isArray(data) ? data : data?.content || data?.items || data?.list || data?.records || [];

// 쪽으로 나뉜 서버 목록({ items, page })을 마지막 쪽까지 이어 받는다. 공지·문의처럼 건수가 많지 않은 목록에 쓴다
const allPages = async (fetchPage) => {
  const first = await fetchPage(0);
  const items = [...asList(first)];
  const total = first?.page?.totalPages ?? 1;
  for (let page = 1; page < total; page += 1) items.push(...asList(await fetchPage(page)));
  return items;
};

const toFullUrl = (url) => {
  if (!url) return null;
  if (/^(https?|file|ph|content|blob|data):/.test(url)) return url;
  return `${serverUrl()}${url.startsWith('/') ? '' : '/'}${url}`;
};

const dateYmd = (d) => {
  const dt = d instanceof Date ? d : new Date(d);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};

const normalizeApprovalKey = (v) => {
  const s = String(v || 'all').toLowerCase();
  return ['all', 'none', 'pending', 'approved', 'rejected', 'warned', 'suspended'].includes(s) ? s : 'all';
};

const isLongTerm = (v) => v === '장기' || String(v || '').toUpperCase() === 'LONG_TERM';
const rentalStart = (b) => b?.startAt || b?.start;
const rentalEnd = (b) => b?.endAt || b?.end;
const rentalUnitCode = (b) => b?.unitCode || b?.unit?.code || b?.unitId || '';
const normalizeBookingForWhen = (b) => ({ ...b, start: rentalStart(b), end: rentalEnd(b) });

const ADMIN_STATUS = { ...statusLabel, RESERVED: '예약자 수령 대기', WAITING: '앞 사용자 반납 대기' };

export function AdminDashboard({ navigation }) {
  const { state, currentUser, policy } = useApp();
  const token = getToken(state, currentUser);
  const [summary, setSummary] = useState(null);
  const [unread, setUnread] = useState(0);
  const [unanswered, setUnanswered] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [showAll, setShowAll] = useState(false);

  useFocusEffect(useCallback(() => {
    if (!token) return;
    let active = true;
    setError('');
    const today = dateYmd(new Date());
    Promise.all([
      adminApi.getSummary(token),
      unreadNotifications().catch(() => null),
      // 미답변 문의·구매 요청 전체 건수는 이용 통계 응답에 있다(운영 현황의 우선 처리 목록은 종류별 20건까지만 담긴다)
      adminApi.getStats(token, { from: today, to: today }).catch(() => null),
    ]).then(([data, unreadRes, stats]) => {
      if (!active) return;
      setSummary(data);
      setUnanswered(stats ? (stats.unansweredInquiries ?? 0) + (stats.unansweredPurchaseRequests ?? 0) : null);
      if (unreadRes !== null && unreadRes !== undefined) {
        setUnread(typeof unreadRes === 'number' ? unreadRes : (unreadRes.count ?? unreadRes.unreadCount ?? 0));
      }
    }).catch((e) => {
      if (active) setError(e.message || '운영 현황을 불러오지 못했습니다.');
    });
    return () => { active = false; };
  }, [token, state?.user?.id, reload]));

  const routePriority = (item) => {
    const type = String(item.type || '').toUpperCase();
    if (['LATE', 'PICKUP_SOON', 'DAMAGE_REPORT'].includes(type)) {
      navigation.navigate('RentalDetail', { bookingId: item.targetId });
    } else if (type === 'STUDENT_PENDING') {
      navigation.navigate('AdminStudentDetail', { userId: item.targetId });
    } else if (type === 'INQUIRY') {
      navigation.navigate('AdminRequests', { type: 'inquiries', targetId: item.targetId });
    } else if (type === 'STAFF_PENDING') {
      navigation.navigate('AdminStaff', { targetId: item.targetId });
    } else if (type === 'PURCHASE_REQUEST') {
      navigation.navigate('AdminRequests', { type: 'purchases', targetId: item.targetId });
    }
  };

  const priorityTone = (type) => {
    const t = String(type || '').toUpperCase();
    if (['LATE', 'DAMAGE_REPORT'].includes(t)) return 'danger';
    if (t === 'STAFF_PENDING') return 'warn';
    return undefined;
  };

  if (!token) {
    const broken = state.bookings.filter((b) => b.brokenReported && policy.HELD.includes(b.status));
    const unanswered = [
      ...state.inquiries.map((x) => ({ ...x, kind: '문의', type: 'inquiries' })),
      ...state.purchases.map((x) => ({ ...x, kind: '구매 요청', type: 'purchases' })),
    ].filter((x) => !x.response);
    const who = (id) => state.users.find((u) => u.id === id)?.name || '탈퇴 회원';
    const pending = state.users.filter((u) => u.role === 'student' && u.approval === 'pending');
    const staffReq = state.users.filter((u) => u.role === 'staff' && u.approval === 'pending');
    const pickup = state.bookings.filter((b) => b.status === 'RESERVED');
    const modelName = (b) => state.models.find((m) => m.id === b.modelId)?.name;
    const items = [
      ...broken.map((b) => ({ key: `broken-${b.id}`, title: `${modelName(b)} · 파손 신고`, subtitle: `${who(b.userId)} · ${b.brokenNote || '내용 없음'}`, tone: 'danger', go: () => navigation.navigate('AdminHandoff', { bookingId: b.id }) })),
      ...pickup.map((b) => ({ key: `pick-${b.id}`, title: `${modelName(b)} · 예약자 수령 대기`, subtitle: `${who(b.userId)} · ${formatWhen(b, 'start')}`, go: () => navigation.navigate('AdminHandoff', { bookingId: b.id }) })),
      ...staffReq.map((u) => ({ key: `staff-${u.id}`, title: `${u.name} · 관리자 권한 요청`, subtitle: u.department, tone: 'warn', go: () => navigation.navigate('AdminStaff') })),
      ...pending.map((u) => ({ key: `user-${u.id}`, title: `${u.name} · 학생증 승인`, subtitle: u.studentNumber, go: () => navigation.navigate('AdminStudentDetail', { userId: u.id }) })),
      ...unanswered.map((x) => ({ key: `req-${x.id}`, title: x.title, subtitle: `${x.kind} 답변 대기 · ${who(x.userId)}`, go: () => navigation.navigate('AdminRequests', { type: x.type }) })),
    ];
    return (
      <Screen>
        <Title subtitle="모든 장소의 운영 현황" right={<BellButton onPress={() => navigation.navigate('Notifications')} />}>관리자 홈</Title>
        <View style={s.actionRow}>
          {[
            ['현장 대여 처리', '예약 없이 온 학생에게 바로 빌려줍니다', 'bag-check-outline', () => navigation.navigate('AdminWalkIn')],
            ['반납 처리', '기기를 찍거나 고유 번호로 찾습니다', 'arrow-undo-outline', () => navigation.navigate('AdminReturnLookup', { mode: 'return' })],
          ].map(([title, text, icon, go]) => (
            <Pressable key={title} accessibilityRole="button" accessibilityLabel={title} onPress={go} android_ripple={{ color: 'rgba(255,255,255,0.24)' }} style={({ pressed }) => [s.action, pressed && s.actionPressed]}>
              <View style={s.actionIcon}><Ionicons name={icon} size={22} color="#fff" /></View>
              <View style={s.actionBody}><Text style={s.actionTitle}>{title}</Text><Text style={s.actionText}>{text}</Text></View>
            </Pressable>
          ))}
        </View>
        <View style={s.statusCard}>
          {[
            ['학생증 승인 대기', pending.length, 'AdminStudents', { approval: 'pending' }],
            ['예약자 대여 처리', pickup.length, 'AdminRentals', { status: 'RESERVED' }],
            ['대여 중', state.bookings.filter((b) => b.status === 'RENTING').length, 'AdminRentals', { status: 'RENTING' }],
          ].map(([label, n, route, params], k) => (
            <Pressable key={label} accessibilityRole="button" accessibilityLabel={`${label} ${n}건 보기`} onPress={() => navigation.navigate(route, { ...params, at: Date.now() })} android_ripple={{ color: c.softPress }} style={({ pressed }) => [s.statusCell, k > 0 && s.statusLine, pressed && s.statusPressed]}>
              <Text style={[s.statusNumber, !n && s.statusZero]}>{n}</Text>
              <Text style={s.statusLabel}>{label}</Text>
            </Pressable>
          ))}
        </View>
        <Section title="우선 처리">
          <Lead>급한 순서로 3건을 먼저 보여 줍니다.</Lead>
          <List>
            {items.slice(0, 3).map((x) => <LinkRow key={x.key} title={x.title} subtitle={x.subtitle} tone={x.tone} onPress={x.go} />)}
            {items.length > 3 ? (
              <Collapse key="more" noDivider open={showAll}>
                {items.slice(3).map((x) => (
                  <React.Fragment key={x.key}><ListLine /><LinkRow title={x.title} subtitle={x.subtitle} tone={x.tone} onPress={x.go} /></React.Fragment>
                ))}
              </Collapse>
            ) : null}
            {!items.length ? <Empty title="처리 대기 항목이 없습니다" /> : null}
          </List>
          {items.length > 3 ? <MoreToggle open={showAll} count={items.length - 3} onPress={() => setShowAll((v) => !v)} /> : null}
        </Section>
        <Section title="운영 도구">
          <List>
            {[
              ['알림 관리', 'AdminNotices'],
              ['문의·구매 요청', 'AdminRequests', unanswered.length ? `답변 대기 ${unanswered.length}건` : null],
              ['운영일·시간 변경', 'AdminOperations'],
              ['관리 기록', 'AdminAudit'],
              ['이용 통계', 'AdminStats'],
              ['관리자 관리', 'AdminStaff'],
            ].map(([label, route, sub]) => (
              <LinkRow key={route} title={label} subtitle={sub || undefined} onPress={() => navigation.navigate(route)} />
            ))}
          </List>
        </Section>
      </Screen>
    );
  }

  // 서버 우선 처리 부제는 '반납 기한 2026-12-07T18:00'처럼 시각을 그대로 붙여 준다. 읽기 쉬운 한국어 시각으로 바꿔 보인다
  const priorities = (summary?.priorities || []).map((item) => ({
    ...item,
    subtitle: String(item.subtitle ?? '').replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?/g, (iso) => formatDate(iso)),
  }));
  // 운영 현황 응답에는 답변 대기 개수 칸이 없어서 우선 처리 목록의 문의·구매 요청 건수로 센다
  const unansweredCount = unanswered ?? priorities.filter((item) => ['INQUIRY', 'PURCHASE_REQUEST'].includes(String(item.type || '').toUpperCase())).length;

  return (
    <Screen>
      <Title subtitle="모든 장소의 운영 현황" right={<BellButton count={unread} onPress={() => navigation.navigate('Notifications')} />}>관리자 홈</Title>
      <View style={s.actionRow}>
        {[
          ['현장 대여 처리', '예약 없이 온 학생에게 바로 빌려줍니다', 'bag-check-outline', () => navigation.navigate('AdminWalkIn')],
          ['반납 처리', '기기를 찍거나 고유 번호로 찾습니다', 'arrow-undo-outline', () => navigation.navigate('AdminReturnLookup', { mode: 'return' })],
        ].map(([title, text, icon, go]) => (
          <Pressable key={title} accessibilityRole="button" accessibilityLabel={title} onPress={go} android_ripple={{ color: 'rgba(255,255,255,0.24)' }} style={({ pressed }) => [s.action, pressed && s.actionPressed]}>
            <View style={s.actionIcon}><Ionicons name={icon} size={22} color="#fff" /></View>
            <View style={s.actionBody}><Text style={s.actionTitle}>{title}</Text><Text style={s.actionText}>{text}</Text></View>
          </Pressable>
        ))}
      </View>
      {error ? (
        <>
          <Banner tone="danger" text={error} />
          <Button title="다시 불러오기" onPress={() => setReload((n) => n + 1)} />
        </>
      ) : !summary ? (
        <Lead>운영 현황을 불러오는 중입니다.</Lead>
      ) : (
        <>
          <View style={s.statusCard}>
            {[
              ['학생증 승인 대기', summary.pendingStudents ?? 0, 'AdminStudents', { approval: 'pending' }],
              ['예약자 대여 처리', summary.pickupWaiting ?? 0, 'AdminRentals', { status: 'RESERVED' }],
              ['대여 중', summary.renting ?? 0, 'AdminRentals', { status: 'RENTING' }],
            ].map(([label, n, route, params], k) => (
              <Pressable key={label} accessibilityRole="button" accessibilityLabel={`${label} ${n}건 보기`} onPress={() => navigation.navigate(route, { ...params, at: Date.now() })} android_ripple={{ color: c.softPress }} style={({ pressed }) => [s.statusCell, k > 0 && s.statusLine, pressed && s.statusPressed]}>
                <Text style={[s.statusNumber, !n && s.statusZero]}>{n}</Text>
                <Text style={s.statusLabel}>{label}</Text>
              </Pressable>
            ))}
          </View>
          <Section title="우선 처리">
            <Lead>급한 순서로 3건을 먼저 보여 줍니다.</Lead>
            <List>
              {priorities.slice(0, 3).map((item, idx) => (
                <LinkRow key={`${item.type}-${item.targetId}-${idx}`} title={item.title} subtitle={item.subtitle} tone={priorityTone(item.type)} onPress={() => routePriority(item)} />
              ))}
              {priorities.length > 3 ? (
                <Collapse key="more" noDivider open={showAll}>
                  {priorities.slice(3).map((item, idx) => (
                    <React.Fragment key={`${item.type}-${item.targetId}-${idx + 3}`}>
                      <ListLine />
                      <LinkRow title={item.title} subtitle={item.subtitle} tone={priorityTone(item.type)} onPress={() => routePriority(item)} />
                    </React.Fragment>
                  ))}
                </Collapse>
              ) : null}
              {!priorities.length ? <Empty title="처리 대기 항목이 없습니다" /> : null}
            </List>
            {priorities.length > 3 ? <MoreToggle open={showAll} count={priorities.length - 3} onPress={() => setShowAll((v) => !v)} /> : null}
          </Section>
        </>
      )}
      <Section title="운영 도구">
        <List>
          {[
            ['알림 관리', 'AdminNotices'],
            ['문의·구매 요청', 'AdminRequests', unansweredCount ? `답변 대기 ${unansweredCount}건` : null],
            ['운영일·시간 변경', 'AdminOperations'],
            ['관리 기록', 'AdminAudit'],
            ['이용 통계', 'AdminStats'],
            ['관리자 관리', 'AdminStaff'],
          ].map(([label, route, sub]) => (
            <LinkRow key={route} title={label} subtitle={sub || undefined} onPress={() => navigation.navigate(route)} />
          ))}
        </List>
      </Section>
    </Screen>
  );
}

export function AdminRentalsScreen({ navigation, route }) {
  const { state, currentUser } = useApp();
  const token = getToken(state, currentUser);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState(route?.params?.status || '전체');
  const [serverList, setServerList] = useState([]);
  const [total, setTotal] = useState(null);
  const [pageInfo, setPageInfo] = useState({ page: 0, totalPages: 1 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (route?.params?.status) setStatus(route.params.status);
  }, [route?.params?.at, route?.params?.status]);

  useFocusEffect(useCallback(() => {
    if (!token) return;
    let active = true;
    setLoading(true);
    setError('');
    const params = { page: 0, size: 50 };
    if (status !== '전체') params.status = status;
    if (q.trim()) params.q = q.trim();
    adminApi.getRentals(token, params).then((data) => {
      if (!active) return;
      const items = asList(data);
      setServerList(items);
      setTotal(data?.page?.totalElements ?? data?.totalElements ?? items.length);
      setPageInfo({ page: 0, totalPages: data?.page?.totalPages ?? 1 });
    }).catch((e) => {
      if (active) setError(e.message || '대여 목록을 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [token, status, q, reload]));

  const list = token
    ? serverList
    : state.bookings
        .filter((b) => status === '전체' || b.status === status)
        .filter((b) => {
          const u = state.users.find((x) => x.id === b.userId);
          const m = state.models.find((x) => x.id === b.modelId);
          return `${u?.name || ''} ${u?.studentNumber || ''} ${m?.name || ''} ${b.unitId || ''}`.toLowerCase().includes(q.toLowerCase());
        })
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  const count = token ? (total ?? list.length) : list.length;
  const loadMore = async () => {
    const params = { page: pageInfo.page + 1, size: 50 };
    if (status !== '전체') params.status = status;
    if (q.trim()) params.q = q.trim();
    try {
      setLoading(true);
      const data = await adminApi.getRentals(token, params);
      setServerList((prev) => [...prev, ...asList(data).filter((x) => !prev.some((y) => y.id === x.id))]);
      setPageInfo({ page: params.page, totalPages: data?.page?.totalPages ?? params.page + 1 });
    } catch (e) {
      Alert.alert('더 불러오지 못했습니다', e.message);
    } finally {
      setLoading(false);
    }
  };
  const hasMore = token && pageInfo.page + 1 < pageInfo.totalPages;

  return (
    <Screen>
      <Title subtitle={`${status === '전체' ? '전체' : ADMIN_STATUS[status]} ${count}건`}>대여 관리</Title>
      <Field label="학생, 모델, 기기 고유 번호 검색" value={q} onChangeText={setQ} />
      <View style={s.chips}>
        {['전체', 'RESERVED', 'RENTING', 'WAITING', 'NO_SHOW', 'RETURNED'].map((x) => (
          <Chip key={x} label={ADMIN_STATUS[x] || x} selected={status === x} onPress={() => setStatus(x)} />
        ))}
      </View>
      {token && error ? (
        <>
          <Banner tone="danger" text={error} />
          <Button title="다시 불러오기" onPress={() => setReload((n) => n + 1)} />
        </>
      ) : null}
      {token && loading && !list.length ? (
        <Lead>대여 목록을 불러오는 중입니다.</Lead>
      ) : (
        <View style={s.rowList}>
          {list.length ? list.map((b) => {
            const studentName = token ? (b.studentName || b.userName || b.student?.name || b.user?.name || '탈퇴 회원') : (state.users.find((u) => u.id === b.userId)?.name || '탈퇴 회원');
            const modelName = token ? (b.modelName || b.model?.name || '') : (state.models.find((m) => m.id === b.modelId)?.name || '');
            const whenObj = normalizeBookingForWhen(b);
            const btnLabel = ['RESERVED', 'WAITING'].includes(b.status) ? '수령 처리' : b.status === 'RENTING' ? '반납 처리' : b.status === 'NO_SHOW' ? '미수령 정정' : '상세 보기';
            const btnTarget = ['RESERVED', 'WAITING', 'RENTING'].includes(b.status) ? 'AdminHandoff' : b.status === 'NO_SHOW' ? 'AdminCorrection' : 'RentalDetail';
            return (
              <Card key={b.id} style={s.card} onPress={() => navigation.navigate('RentalDetail', { bookingId: b.id })}>
                <View style={s.row}>
                  <Text style={s.heading}>{studentName}</Text>
                  <Pill text={ADMIN_STATUS[b.status] || b.status} tone={statusTone[b.status]} />
                </View>
                <Text style={s.meta} numberOfLines={2}>{modelName}{whenObj.start ? ` · ${formatWhen(whenObj, 'start')}` : ''}</Text>
                <Button title={btnLabel} kind="secondary" compact onPress={() => navigation.navigate(btnTarget, { bookingId: b.id })} />
              </Card>
            );
          }) : <Empty title="기록이 없습니다" />}
          {hasMore ? <Button title={loading ? '불러오는 중...' : `더 보기 (${list.length}/${count})`} kind="secondary" disabled={loading} onPress={loadMore} /> : null}
        </View>
      )}
    </Screen>
  );
}

export function AdminWalkIn({ navigation }) {
  const { state, currentUser, run, policy } = useApp();
  const token = getToken(state, currentUser);
  const [number, setNumber] = useState('');
  const [studentId, setStudentId] = useState(null);
  const [serverStudent, setServerStudent] = useState(null);
  const [serverModels, setServerModels] = useState([]);
  const [walkInOptions, setWalkInOptions] = useState(null);
  const [modelId, setModelId] = useState(null);
  const [unitId, setUnitId] = useState('');
  const [end, setEnd] = useState(null);
  const [mail, setMail] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [error, setError] = useState('');
  const [studentReservations, setStudentReservations] = useState([]);

  useFocusEffect(useCallback(() => {
    if (!token) return;
    let active = true;
    setLoading(true);
    setError('');
    adminApi.getModels(token, { page: 0, size: 100 }).then((data) => {
      if (active) setServerModels(asList(data).filter((m) => !m.archived));
    }).catch((e) => {
      if (active) setError(e.message || '모델 목록을 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [token]));

  useEffect(() => {
    if (!token) return;
    if (!serverStudent?.studentNumber || !modelId) {
      setWalkInOptions(null);
      return;
    }
    let active = true;
    setOptionsLoading(true);
    setError('');
    adminApi.getWalkInOptions(token, { studentNumber: serverStudent.studentNumber, modelId }).then((data) => {
      if (active) setWalkInOptions(data);
    }).catch((e) => {
      if (active) {
        setWalkInOptions(null);
        setError(e.message || '현장 대여 가능 옵션을 불러오지 못했습니다.');
      }
    }).finally(() => {
      if (active) setOptionsLoading(false);
    });
    return () => { active = false; };
  }, [token, serverStudent?.studentNumber, modelId]);

  const student = token ? serverStudent : state.users.find((u) => u.id === studentId);
  const held = (m) => state.bookings.filter((b) => b.modelId === m.id && policy.HELD.includes(b.status)).map((b) => b.unitId);
  const freeUnitsLocal = (m) => (m ? m.units.filter((u) => u.condition === 'NORMAL' && !held(m).includes(u.id)) : []);
  const models = token ? serverModels : state.models.filter((m) => !m.archived && freeUnitsLocal(m).length && policy.walkInEndOptions(state, m).length);
  const model = models.find((m) => String(m.id) === String(modelId));

  const serverUnits = walkInOptions ? asList(walkInOptions.units || walkInOptions.availableUnits || []) : [];
  const serverEndRaw = walkInOptions ? (walkInOptions.endOptions || walkInOptions.returnOptions || walkInOptions.availableEnds || walkInOptions.options || []) : [];
  const ends = token
    ? serverEndRaw.map((o) => (typeof o === 'string' ? { end: o } : { end: o.endAt || o.end || o.value, label: o.label }))
    : (model ? policy.walkInEndOptions(state, model) : []);
  // 반납 기한 기본값: 받은 칸은 이미 최대 대여 시간·운영 종료·다음 예약 안쪽이라, 가장 긴 마지막 칸을 미리 골라 둔다(관리자가 바꿀 수 있음)
  const endKey = ends.map((o) => o.end).join('|');
  useEffect(() => {
    if (!ends.length) return;
    if (!end || !ends.some((o) => o.end === end)) setEnd(ends[ends.length - 1].end);
  }, [endKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const reservations = token
    ? studentReservations
    : (student ? state.bookings.filter((b) => b.userId === student.id && ['RESERVED', 'WAITING'].includes(b.status)) : []);

  // 서버 모드: 연체·정지·같은 종류 대여 등 빌려줄 수 없는 이유는 현장 대여 옵션의 eligible·blockReason으로 받는다
  const blockReason = token && walkInOptions && walkInOptions.eligible === false ? (walkInOptions.blockReason || '대여할 수 없는 학생입니다') : null;
  const overdue = token
    ? false
    : (student ? state.bookings.some((b) => b.userId === student.id && policy.HELD.includes(b.status) && new Date(b.end) <= new Date()) : false);

  const findStudent = async () => {
    const q = number.trim();
    if (!q) { Alert.alert('학번을 입력해 주세요'); return; }
    if (!token) {
      const u = state.users.find((x) => x.role === 'student' && x.studentNumber === q);
      if (!u) { Alert.alert('학생을 찾을 수 없습니다', '학번을 확인해 주세요.'); return; }
      setStudentId(u.id);
      return;
    }
    try {
      const data = await adminApi.getStudents(token, { q, page: 0, size: 100 });
      const items = asList(data);
      // 서버 검색은 이름·학번·이메일 부분 일치라 다른 학생이 섞여 나온다. 학번이 정확히 같은 학생만 고른다
      const exact = items.find((x) => String(x.studentNumber) === q);
      if (!exact) { Alert.alert('학생을 찾을 수 없습니다', '학번 전체를 정확히 입력해 주세요.'); return; }
      setServerStudent(exact);
      setStudentId(exact.id);
      // 오늘 받기로 한 예약이 있으면 예약자 대여로 처리하도록 알려 준다
      adminApi.lookupPickups(token, { studentNumber: exact.studentNumber })
        .then((list) => setStudentReservations(asList(list)))
        .catch(() => setStudentReservations([]));
    } catch (e) {
      Alert.alert('학생 조회 실패', e.message);
    }
  };

  const pickModel = (id) => { setModelId(id); setUnitId(''); setEnd(null); setMail(false); };

  const fromCode = async (v) => {
    const code = String(v).trim();
    setScanning(false);
    if (!token) {
      const m = state.models.find((x) => !x.archived && x.units.some((u) => u.id === code));
      if (!m) { Alert.alert('기기를 찾을 수 없습니다', '읽은 코드와 일치하는 기기 고유 번호가 없습니다.'); return; }
      if (!freeUnitsLocal(m).some((u) => u.id === code)) { Alert.alert('빌려줄 수 없는 기기입니다', '대여 중이거나 점검 중인 기기입니다.'); return; }
      setModelId(m.id); setUnitId(code); setEnd(null);
      return;
    }
    try {
      const info = await adminApi.getUnitByCode(token, code);
      const foundModelId = info?.modelId || info?.model?.id;
      const foundCode = info?.code || info?.unitCode || code;
      if (!foundModelId) { Alert.alert('기기를 찾을 수 없습니다', '읽은 코드와 일치하는 기기 정보가 없습니다.'); return; }
      setModelId(foundModelId);
      setUnitId(foundCode);
      setEnd(null);
    } catch (e) {
      Alert.alert('기기를 찾을 수 없습니다', e.message);
    }
  };

  const label = (iso) => {
    const d = new Date(iso);
    const today = new Date().toDateString() === d.toDateString();
    return today ? `오늘 ${formatTime(iso)}까지` : `${formatDate(iso)}까지`;
  };

  const start = async () => {
    try {
      if (token) {
        await adminApi.createWalkIn(token, {
          studentNumber: student.studentNumber,
          modelId: model.id,
          unitCode: unitId,
          end,
          professorMailChecked: mail,
        });
        Alert.alert('현장 대여 시작', `${student.name} 학생에게 ${model.name} ${unitId}을(를) 빌려주었습니다.`, [{ text: '확인', onPress: () => navigation.goBack() }]);
        return;
      }
      const next = policy.walkIn(state, student?.id, modelId, unitId, end, currentUser.id, new Date(), mail);
      run(() => next);
      Alert.alert('현장 대여 시작', `${student.name} 학생에게 ${model.name} ${unitId}을(를) 빌려주었습니다.`, [{ text: '확인', onPress: () => navigation.goBack() }]);
    } catch (e) {
      Alert.alert('빌려줄 수 없습니다', e.message);
    }
  };

  const unitOptions = token
    ? serverUnits.map((u) => {
        const code = u.code || u.unitCode || u.id;
        return { value: code, label: `${code} · ${u.name || ''}`, model, sub: `기기 번호 ${code}`, title: u.name || code };
      })
    : (model ? freeUnitsLocal(model).map((u) => ({ value: u.id, label: `${u.id} · ${u.name}`, model, sub: `기기 번호 ${u.id}`, title: u.name })) : []);

  const studentApproved = String(student?.approval || '').toLowerCase() === 'approved';
  const studentSuspended = token ? suspOf(student).suspended : (student ? policy.suspended(state, student.id) : false);
  const studentWarnCount = token ? (student?.activeWarningCount ?? student?.warningCount ?? 0) : (student ? policy.activeWarnings(state, student.id).length : 0);
  const ready = student && model && unitId && end && !blockReason && (!isLongTerm(model.rentalType) || mail);

  return (
    <Screen>
      <Lead>예약 없이 온 학생에게 바로 빌려줍니다. 반납 기한은 이 기자재로 빌릴 수 있는 가장 긴 시간으로 미리 골라 두며, 바꿀 수 있습니다.</Lead>
      {token && error ? <Banner tone="danger" text={error} /> : null}
      <ScanSheet visible={scanning} onClose={() => setScanning(false)} onScanned={fromCode} title="대여 기기 스캔" />
      <Section title="1. 학생">
        <Field label="학번" value={number} onChangeText={(v) => { setNumber(v); setStudentId(null); setServerStudent(null); setStudentReservations([]); }} keyboardType="number-pad" placeholder="학생증의 학번" disabled={!token && !models.length} />
        {!student ? (
          <Button title="학생 찾기" kind="secondary" disabled={!token && !models.length} onPress={findStudent} />
        ) : (
          <Card style={s.card}>
            <View style={s.row}>
              <Text style={s.heading}>{student.name}</Text>
              <Pill
                text={!studentApproved ? '학생증 승인 대기' : studentSuspended ? '이용 정지' : overdue ? '연체 중' : blockReason ? '대여 불가' : '대여 가능'}
                tone={!studentApproved || studentSuspended || overdue || blockReason ? 'danger' : 'good'}
              />
            </View>
            <Text style={s.meta}>{student.studentNumber} · 유효 경고 {studentWarnCount}회 · 학생증은 창구에서 확인해 주세요</Text>
            {blockReason ? <Text style={s.meta}>{blockReason}</Text> : null}
          </Card>
        )}
        {reservations.length ? <Banner tone="warn" text={`이 학생은 예약이 ${reservations.length}건 있습니다. 예약한 기자재라면 예약자 대여로 처리해 주세요.`} /> : null}
        {reservations.map((b) => (
          <Button
            key={b.id}
            title={`${token ? (b.modelName || '예약 기자재') : state.models.find((m) => m.id === b.modelId)?.name} · 예약자 대여 처리`}
            kind="secondary"
            compact
            onPress={() => navigation.navigate('AdminHandoff', { bookingId: b.id })}
          />
        ))}
      </Section>
      <Section title="2. 기기">
        {token && loading ? <Lead>기자재 목록을 불러오는 중입니다.</Lead> : null}
        {!token && !models.length ? (
          <Banner
            tone="warn"
            text={(() => {
              const now = new Date();
              const h = state.holidays.find((x) => x.date === policy.dateKey(now));
              if (h) return `오늘은 쉬는 날(${h.reason})이라 현장 대여를 할 수 없습니다.`;
              if (policy.closedDay(state, now)) return '오늘은 주말이라 현장 대여를 할 수 없습니다.';
              const hm = now.getHours() * 60 + now.getMinutes();
              if (hm < 9 * 60 || hm >= 20 * 60) return '지금은 운영 시간(09:00~20:00)이 아니라 현장 대여를 할 수 없습니다.';
              return '지금 빌려줄 수 있는 기기가 없습니다. 모든 기기가 나가 있거나 곧 예약이 있습니다.';
            })()}
          />
        ) : null}
        <Button title="QR·바코드 찍기" kind="secondary" icon="qr-code-outline" compact disabled={!models.length} onPress={() => setScanning(true)} />
        <SelectField
          label="모델"
          value={modelId}
          onChange={pickModel}
          disabled={!models.length}
          placeholder={`모델 ${models.length}개`}
          options={models.map((m) => ({
            value: m.id,
            model: token ? undefined : m,
            label: token ? `${m.name} (${m.category || ''})` : `${m.name} · 남은 기기 ${freeUnitsLocal(m).length}대`,
            sub: m.category,
            title: m.name,
            meta: token ? (m.location || '') : `남은 기기 ${freeUnitsLocal(m).length}대`,
          }))}
          unknown={() => model?.name || ''}
        />
        {token && optionsLoading ? <Lead>대여 가능한 기기와 시간을 확인하는 중입니다.</Lead> : null}
        <SelectField
          label="기기"
          value={unitId}
          onChange={setUnitId}
          disabled={!model || (token && !student)}
          placeholder={!model ? '모델을 먼저 고르세요' : (token && !student) ? '학생을 먼저 찾으세요' : `선택 가능 기기 ${unitOptions.length}대`}
          options={unitOptions}
          unknown={(v) => v}
        />
      </Section>
      <Section title="3. 반납 기한">
        {!model || (token && !student) ? (
          <SelectField label="반납 기한" value={null} onChange={() => {}} disabled placeholder={token && !student ? '학생과 모델을 먼저 고르세요' : '모델을 먼저 고르세요'} options={[]} />
        ) : ends.length ? (
          <SelectField label="반납 기한" value={end} onChange={setEnd} placeholder="고르세요" options={ends.map((o) => ({ value: o.end, label: o.label || label(o.end) }))} />
        ) : (
          <Banner tone="warn" text={blockReason ? `지금은 빌려줄 수 없습니다. ${blockReason}` : '지금은 이 모델을 빌려줄 수 없습니다. 운영 시간 밖이거나 쉬는 날(주말·공휴일)이거나, 곧 예약이 있습니다.'} />
        )}
        {model && isLongTerm(model.rentalType) ? <CheckRow label="지도교수 메일 현장 확인" checked={mail} onPress={() => setMail(!mail)} /> : null}
      </Section>
      <Button title="현장 대여 시작" disabled={!ready} onPress={start} />
    </Screen>
  );
}

export function AdminHandoffScreen({ route, navigation }) {
  const { state, currentUser, run, policy } = useApp();
  const token = getToken(state, currentUser);
  const bookingId = route.params?.bookingId;
  const scanned = route.params?.code || '';
  const [serverBooking, setServerBooking] = useState(null);
  const [serverModel, setServerModel] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [code, setCode] = useState(scanned);
  const [condition, setCondition] = useState('NORMAL');
  const [mail, setMail] = useState(false);
  const [scanning, setScanning] = useState(false);

  useFocusEffect(useCallback(() => {
    if (!token || !bookingId) return;
    let active = true;
    setLoading(true);
    setError('');
    adminApi.getRental(token, bookingId).then(async (data) => {
      if (!active) return;
      setServerBooking(data);
      if (!scanned && rentalUnitCode(data)) setCode(rentalUnitCode(data));
      const mId = data?.modelId || data?.model?.id;
      if (mId) {
        try {
          const mDetail = await adminApi.getModelDetail(token, mId);
          if (active) setServerModel(mDetail);
        } catch (_) {}
      }
    }).catch((e) => {
      if (active) setError(e.message || '대여 정보를 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [token, bookingId, reload]));

  const b = token ? serverBooking : state.bookings.find((x) => x.id === bookingId);
  const returning = b ? (policy.HELD.includes(b.status) || b.status === 'OVERDUE') : false;

  useEffect(() => {
    if (b) navigation.setOptions({ title: returning ? '반납 처리' : '수령 처리' });
  }, [navigation, returning, b?.status]);

  if (token && loading && !b) return <Screen><Lead>대여 정보를 불러오는 중입니다.</Lead></Screen>;
  if (token && error && !b) return <Screen><Banner tone="danger" text={error} /><Button title="다시 불러오기" onPress={() => setReload((n) => n + 1)} /></Screen>;
  if (!b) return <Screen><Empty title="예약이 없습니다" /></Screen>;

  const model = token ? (serverModel || b.model || { name: b.modelName || '기자재', units: [], rentalType: b.rentalType }) : state.models.find((m) => m.id === b.modelId);
  const units = model?.units || [];
  const normalUnits = units.filter((u) => String(u.condition || u.status || 'NORMAL').toUpperCase() === 'NORMAL' && !u.inUse);
  const applicantName = token ? (b.studentName || b.userName || b.student?.name || b.user?.name || '') : (state.users.find((u) => u.id === b.userId)?.name || '');
  const whenObj = normalizeBookingForWhen(b);

  const handleScan = async (v) => {
    const raw = String(v).trim();
    setScanning(false);
    if (!token) { setCode(raw); return; }
    try {
      const unitInfo = await adminApi.getUnitByCode(token, raw);
      setCode(unitInfo?.code || unitInfo?.unitCode || raw);
    } catch (_) {
      setCode(raw);
    }
  };

  const submit = async () => {
    if (!code.trim()) { Alert.alert('기기 고유 번호를 입력해 주세요'); return; }
    try {
      if (token) {
        if (returning) {
          await adminApi.returnRental(token, b.id, { unitCode: code.trim(), condition });
        } else {
          await adminApi.pickupRental(token, b.id, { unitCode: code.trim(), professorMailChecked: mail });
        }
        Alert.alert('처리 완료', returning ? '반납 및 기기 상태가 반영되었습니다.' : '대여가 시작되었습니다.', [{ text: '확인', onPress: () => navigation.goBack() }]);
        return;
      }
      const next = returning ? policy.returnUnit(state, b.id, code.trim(), condition, currentUser.id) : policy.pickup(state, b.id, code.trim(), currentUser.id, new Date(), mail);
      run(() => next);
      Alert.alert('처리 완료', returning ? '반납 및 기기 상태가 반영되었습니다.' : '대여가 시작되었습니다.', [{ text: '확인', onPress: () => navigation.goBack() }]);
    } catch (e) {
      Alert.alert('처리할 수 없습니다', e.message);
    }
  };

  return (
    <Screen>
      <Title subtitle={ADMIN_STATUS[b.status] || b.status}>{model?.name || ''}</Title>
      <Banner text={returning && scanned ? '찾을 때 쓴 기기 고유 번호가 들어 있습니다.' : '기기에 붙은 QR·바코드를 찍거나 고유 번호를 입력해 주세요.'} />
      <ScanSheet visible={scanning} onClose={() => setScanning(false)} onScanned={handleScan} title={returning ? '반납 기기 스캔' : '수령 기기 스캔'} />
      <Card>
        <Text style={s.heading}>신청자 {applicantName}</Text>
        {whenObj.start && whenObj.end ? <Text style={s.meta}>{formatWhen(whenObj, 'start')} → {formatWhen(whenObj, 'end')}</Text> : null}
        <Text style={s.meta}>예약 기기: {rentalUnitCode(b) || '수령 시 배정'}</Text>
      </Card>
      <Field label="기기 고유 번호" value={code} onChangeText={setCode} disabled={returning && !!scanned} placeholder={returning ? rentalUnitCode(b) : (normalUnits[0]?.code || normalUnits[0]?.id || '')} />
      {returning && scanned ? null : <Button title="QR·바코드 찍기" kind="secondary" icon="qr-code-outline" compact onPress={() => setScanning(true)} />}
      {!returning ? (
        <SelectField
          label="배정할 기기"
          value={code}
          onChange={setCode}
          placeholder={`목록에서 고르기 (${normalUnits.length}대)`}
          options={normalUnits.map((u) => {
            const uCode = u.code || u.unitCode || u.id;
            return { value: uCode, label: `${uCode} · ${u.name || ''}`, model: token ? undefined : model, sub: `기기 번호 ${uCode}`, title: u.name || uCode };
          })}
          unknown={(v) => `${v} · 배정 가능 목록에 없는 번호`}
        />
      ) : (
        <Section title="반납 기기 상태">
          <View style={s.row}>
            <Button title="정상" kind={condition === 'NORMAL' ? 'primary' : 'secondary'} style={s.half} onPress={() => setCondition('NORMAL')} />
            <Button title="훼손" kind={condition === 'DAMAGED' ? 'danger' : 'secondary'} style={s.half} onPress={() => setCondition('DAMAGED')} />
          </View>
          {b.brokenReported ? <Banner text={`학생이 대여 중 이상을 신고했습니다. 신고 내용: ${b.brokenNote || '내용 없음'}`} tone="warn" /> : null}
        </Section>
      )}
      {isLongTerm(model?.rentalType) && !returning ? <CheckRow label="지도교수 메일 현장 확인" checked={mail} onPress={() => setMail(!mail)} /> : null}
      <Button title={returning ? '반납 완료 처리' : '수령 완료 처리'} onPress={submit} />
    </Screen>
  );
}

export function AdminCorrectionScreen({ route, navigation }) {
  const { state, currentUser, run, policy } = useApp();
  const token = getToken(state, currentUser);
  const bookingId = route.params?.bookingId;
  const [serverBooking, setServerBooking] = useState(null);
  const [serverModel, setServerModel] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [unit, setUnit] = useState(null);
  const [time, setTime] = useState(null);
  const [mail, setMail] = useState(false);

  useFocusEffect(useCallback(() => {
    if (!token || !bookingId) return;
    let active = true;
    setLoading(true);
    setError('');
    adminApi.getRental(token, bookingId).then(async (data) => {
      if (!active) return;
      setServerBooking(data);
      const mId = data?.modelId || data?.model?.id;
      if (mId) {
        try {
          const mDetail = await adminApi.getModelDetail(token, mId);
          if (active) setServerModel(mDetail);
        } catch (_) {}
      }
    }).catch((e) => {
      if (active) setError(e.message || '기록을 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [token, bookingId]));

  const b = token ? serverBooking : state.bookings.find((x) => x.id === bookingId);
  if (token && loading && !b) return <Screen><Lead>기록을 불러오는 중입니다.</Lead></Screen>;
  if (token && error && !b) return <Screen><Banner tone="danger" text={error} /></Screen>;
  if (!b) return <Screen><Empty title="기록이 없습니다" /></Screen>;

  const model = token ? (serverModel || b.model || { name: b.modelName || '', units: [], operatingTime: '09:00~20:00' }) : state.models.find((m) => m.id === b.modelId);
  const studentName = token ? (b.studentName || b.userName || b.student?.name || '탈퇴 회원') : (state.users.find((u) => u.id === b.userId)?.name || '탈퇴 회원');
  const startIso = rentalStart(b);
  const endIso = rentalEnd(b);
  const whenObj = normalizeBookingForWhen(b);

  const units = token
    ? (model.units || []).filter((u) => String(u.condition || u.status || 'NORMAL').toUpperCase() === 'NORMAL' && !u.inUse)
    : (() => {
        const held = model.units.filter((u) => state.bookings.some((x) => x.id !== b.id && x.modelId === model.id && x.unitId === u.id && policy.HELD.includes(x.status))).map((u) => u.id);
        return model.units.filter((u) => u.condition === 'NORMAL' && !held.includes(u.id));
      })();

  const open = token
    ? (() => { const d = new Date(startIso); d.setHours(9, 0, 0, 0); return d.getTime(); })()
    : policy.openFor(state, model, startIso).getTime();
  const last = token
    ? Math.min((() => { const d = new Date(startIso); d.setHours(20, 0, 0, 0); return d.getTime(); })(), new Date(endIso).getTime() - 1, Date.now())
    : Math.min(policy.closeFor(state, model, startIso).getTime(), new Date(endIso).getTime() - 1, Date.now());

  const apply = async () => {
    if (!time || !unit) { Alert.alert('실제 수령 시각과 기기 고유 번호를 골라 주세요'); return; }
    try {
      if (token) {
        await adminApi.correctNoShow(token, b.id, { unitCode: unit, actualPickedAt: toKst(time), professorMailChecked: mail });
        Alert.alert('정정 완료', '미수령 정정이 저장되었습니다.', [{ text: '확인', onPress: () => navigation.goBack() }]);
        return;
      }
      const next = policy.correctNoShow(state, b.id, unit, currentUser.id, new Date(time), mail);
      run(() => next);
      navigation.goBack();
    } catch (e) {
      Alert.alert('정정할 수 없습니다', e.message);
    }
  };

  return (
    <Screen>
      <Card style={s.card}>
        <View style={s.row}><Text style={s.heading}>{studentName}</Text><Pill text="미수령" tone="danger" /></View>
        <Text style={s.meta} numberOfLines={2}>{model.name} · {formatWhen(whenObj, 'start')}</Text>
      </Card>
      <Banner text="학생이 실제로 기기를 받아 간 게 확인될 때만 정정하세요. 이 예약의 미수령 경고가 철회되고 관리 기록에 남습니다." tone="warn" />
      <ClockField label={`실제 수령 시각 (${formatDay(startIso)})`} value={time} onChange={setTime} min={open} max={last} placeholder="운영 시간 안에서 5분 단위" />
      <SelectField
        label="기기 고유 번호"
        value={unit}
        onChange={setUnit}
        placeholder={`고를 수 있는 기기 ${units.length}대`}
        options={units.map((u) => {
          const uCode = u.code || u.unitCode || u.id;
          return { value: uCode, label: `${uCode} · ${u.name || ''}`, model: token ? undefined : model, sub: `기기 번호 ${uCode}`, title: u.name || uCode };
        })}
      />
      {isLongTerm(model.rentalType) ? <Button title={mail ? '교수 메일 확인됨' : '교수 메일 현장 확인'} kind="secondary" onPress={() => setMail(!mail)} /> : null}
      <Button title="정정 저장" disabled={!time || !unit} onPress={apply} />
    </Screen>
  );
}

export function AdminStudentsScreen({ navigation, route }) {
  const { state, currentUser, policy } = useApp();
  const token = getToken(state, currentUser);
  const [approval, setApproval] = useState(normalizeApprovalKey(route?.params?.approval));
  const [q, setQ] = useState('');
  const [serverList, setServerList] = useState([]);
  const [total, setTotal] = useState(null);
  const [pageInfo, setPageInfo] = useState({ page: 0, totalPages: 1 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (route?.params?.approval) setApproval(normalizeApprovalKey(route.params.approval));
  }, [route?.params?.at, route?.params?.approval]);

  const studentParams = (page) => {
    const params = { page, size: 50 };
    if (q.trim()) params.q = q.trim();
    if (['none', 'pending', 'approved', 'rejected'].includes(approval)) {
      params.approval = approval.toUpperCase();
    } else if (approval === 'warned') {
      params.hasWarnings = true;
    } else if (approval === 'suspended') {
      params.suspended = true;
    }
    return params;
  };
  const loadMore = async () => {
    const params = studentParams(pageInfo.page + 1);
    try {
      setLoading(true);
      const data = await adminApi.getStudents(token, params);
      setServerList((prev) => [...prev, ...asList(data).filter((x) => !prev.some((y) => y.id === x.id))]);
      setPageInfo({ page: params.page, totalPages: data?.page?.totalPages ?? params.page + 1 });
    } catch (e) {
      Alert.alert('더 불러오지 못했습니다', e.message);
    } finally {
      setLoading(false);
    }
  };

  useFocusEffect(useCallback(() => {
    if (!token) return;
    let active = true;
    setLoading(true);
    setError('');
    const params = studentParams(0);
    adminApi.getStudents(token, params).then((data) => {
      if (!active) return;
      const items = asList(data);
      setServerList(items);
      setTotal(data?.page?.totalElements ?? data?.totalElements ?? items.length);
      setPageInfo({ page: 0, totalPages: data?.page?.totalPages ?? 1 });
    }).catch((e) => {
      if (active) setError(e.message || '학생 목록을 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [token, approval, q, reload]));

  const labels = { all: '전체', pending: '학생증 승인 대기', approved: '승인', rejected: '반려', warned: '경고', suspended: '정지' };
  const statusLabels = { none: '미제출', pending: '학생증 승인 대기', approved: '승인', rejected: '반려' };

  const info = (u) => {
    if (token) {
      const stop = suspOf(u).suspended;
      const warns = u.activeWarningCount ?? u.warningCount ?? (Array.isArray(u.warnings) ? u.warnings.length : 0);
      return { stop, warns };
    }
    return { stop: policy.suspended(state, u.id), warns: policy.activeWarnings(state, u.id).length };
  };

  const matchLocal = (u) => {
    const { stop, warns } = info(u);
    return approval === 'all' || (approval === 'suspended' ? stop : approval === 'warned' ? !stop && warns > 0 : String(u.approval).toLowerCase() === approval);
  };

  const pills = (u) => {
    const { stop, warns } = info(u);
    const ap = String(u.approval || '').toLowerCase();
    const list = [{ text: statusLabels[ap] || u.approval, tone: ap === 'approved' ? 'good' : ap === 'rejected' ? 'orange' : 'neutral' }];
    if (stop) list.push({ text: '이용 정지', tone: 'danger' });
    else if (warns) list.push({ text: `경고 ${warns}회`, tone: 'warn' });
    return list;
  };

  const sub = (u) => {
    const { stop, warns } = info(u);
    if (stop) return suspOf(u).untilReturn ? `경고 ${warns}회 · 기기 반납 전까지 정지` : suspOf(u).until ? `경고 ${warns}회 · ${formatDay(suspOf(u).until)}까지 정지` : `경고 ${warns}회 · 이용 정지`;
    if (warns) {
      if (token) return [u.studentNumber, `경고 ${warns}회`, u.email].filter(Boolean).join(' · ');
      const last = [...policy.activeWarnings(state, u.id)].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
      return `${u.studentNumber} · 최근 경고 ${formatDay(last.createdAt)}`;
    }
    return [u.studentNumber, u.email].filter(Boolean).join(' · ');
  };

  const list = token
    ? serverList
    : state.users.filter((u) => u.role === 'student' && matchLocal(u) && `${u.name} ${u.studentNumber} ${u.email}`.toLowerCase().includes(q.toLowerCase()));
  const count = token ? (total ?? list.length) : list.length;

  return (
    <Screen>
      <Title subtitle={token && loading && !list.length ? '불러오는 중' : `${labels[approval] || approval} ${count}명`}>학생 관리</Title>
      <Field label="이름, 학번, 이메일 검색" value={q} onChangeText={setQ} />
      <View style={s.chips}>
        {Object.entries(labels).map(([k, v]) => <Chip key={k} label={v} selected={approval === k} onPress={() => setApproval(k)} />)}
      </View>
      {token && error ? (
        <>
          <Banner tone="danger" text={error} />
          <Button title="다시 불러오기" onPress={() => setReload((n) => n + 1)} />
        </>
      ) : null}
      {token && loading && !list.length ? (
        <Lead>학생 목록을 불러오는 중입니다.</Lead>
      ) : (
        <View style={s.rowList}>
          {list.length ? list.map((u) => (
            <Card key={u.id} style={s.card} onPress={() => navigation.navigate('AdminStudentDetail', { userId: u.id })}>
              <View style={s.row}>
                <Text style={s.heading}>{u.name || '이름 미입력'}</Text>
                <View style={s.pills}>{pills(u).map((p) => <Pill key={p.text} text={p.text} tone={p.tone} />)}</View>
              </View>
              <Text style={s.meta} numberOfLines={2}>{sub(u)}</Text>
            </Card>
          )) : <Empty title="해당하는 학생이 없습니다" />}
          {token && pageInfo.page + 1 < pageInfo.totalPages ? <Button title={loading ? '불러오는 중...' : `더 보기 (${list.length}/${count})`} kind="secondary" disabled={loading} onPress={loadMore} /> : null}
        </View>
      )}
    </Screen>
  );
}

export function AdminStaffScreen() {
  const { state, currentUser, run, policy } = useApp();
  const token = getToken(state, currentUser);
  const myId = state?.user?.id ?? currentUser?.id;
  const [reasons, setReasons] = useState({});
  const [staffData, setStaffData] = useState({ requests: [], admins: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useFocusEffect(useCallback(() => {
    if (!token) return;
    let active = true;
    setLoading(true);
    setError('');
    adminApi.getStaff(token).then((data) => {
      if (!active) return;
      setStaffData({
        requests: Array.isArray(data?.requests) ? data.requests : [],
        admins: Array.isArray(data?.admins) ? data.admins : [],
      });
    }).catch((e) => {
      if (active) setError(e.message || '관리자 목록을 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [token, reload]));

  const requests = token ? staffData.requests : state.users.filter((u) => u.role === 'staff' && u.approval === 'pending');
  const admins = token ? staffData.admins : state.users.filter((u) => u.role === 'admin');

  const decide = (u, ok) => {
    const reason = (reasons[u.id] || '').trim();
    if (!ok && !reason) { Alert.alert('거절 사유를 입력해 주세요'); return; }
    if (!ok && reason.length > 200) { Alert.alert('거절 사유는 200자 이하로 입력해 주세요'); return; }
    const go = async () => {
      if (token) {
        try {
          if (ok) await adminApi.approveStaff(token, u.id);
          else await adminApi.rejectStaff(token, u.id, { reason });
          setReasons((r) => ({ ...r, [u.id]: '' }));
          setReload((n) => n + 1);
        } catch (e) {
          Alert.alert('처리 실패', e.message || '요청을 처리하지 못했습니다.');
          if (e.status === 409 || e.errorCode === 'APPROVAL_NOT_PENDING') setReload((n) => n + 1);
        }
        return;
      }
      run((prev) => {
        const n = policy.clone(prev);
        const t = n.users.find((x) => x.id === u.id);
        if (ok) { t.role = 'admin'; t.approval = 'approved'; t.approvedBy = currentUser.id; }
        else { t.approval = 'rejected'; t.rejectReason = reason; }
        policy.notify(n, u.id, ok ? '관리자 권한 승인' : '관리자 권한 요청 거절', ok ? '이제 관리자 화면을 쓸 수 있습니다.' : reason, 'ACCOUNT');
        return n;
      });
    };
    if (ok) {
      confirm('관리자로 승인', `${u.name} 님을 관리자로 승인합니다. 관리자는 모든 대여와 학생 정보를 다룰 수 있습니다.`, go);
    } else {
      go();
    }
  };

  return (
    <Screen>
      {/* 머리줄에 이미 '관리자 관리'가 있어 본문 제목은 두지 않는다 */}
      <Lead>{`요청 ${requests.length}건 · 관리자 ${admins.length}명`}</Lead>
      {token && error ? (
        <>
          <Banner tone="danger" text={error} />
          <Button title="다시 불러오기" onPress={() => setReload((n) => n + 1)} />
        </>
      ) : null}
      {token && loading && !requests.length && !admins.length ? (
        <Lead>관리자 정보를 불러오는 중입니다.</Lead>
      ) : (
        <>
          <Section title="관리자 권한 요청">
            <View style={s.rowList}>
              {requests.length ? requests.map((u) => (
                <Card key={u.id} style={s.card}>
                  <View style={s.row}><Text style={s.heading}>{u.name}</Text><Pill text="승인 대기" tone="warn" /></View>
                  <Text style={s.meta}>{u.department ? `${u.department} · ` : ''}{u.email}{u.requestedAt ? ` · ${formatDate(u.requestedAt)}` : ''}</Text>
                  <Button title="관리자로 승인" onPress={() => decide(u, true)} />
                  <Field label="거절 사유" value={reasons[u.id] || ''} onChangeText={(v) => setReasons((r) => ({ ...r, [u.id]: v }))} />
                  <Button title="사유와 함께 거절" kind="danger" onPress={() => decide(u, false)} />
                </Card>
              )) : <Empty title="받은 요청이 없습니다" />}
            </View>
          </Section>
          <Section title="지금 관리자">
            <View style={s.rowList}>
              {admins.map((u) => (
                <Card key={u.id} style={s.card}>
                  <View style={s.row}>
                    <Text style={s.heading}>{u.name}</Text>
                    {String(u.id) === String(myId) ? <Pill text="나" tone="good" /> : null}
                  </View>
                  <Text style={s.meta}>{u.department ? `${u.department} · ` : ''}{u.email}</Text>
                </Card>
              ))}
            </View>
          </Section>
        </>
      )}
    </Screen>
  );
}

function StudentIdPhoto({ user }) {
  const photoUri = toFullUrl(user.studentIdImageUrl || user.studentIdPhoto);
  const [width, setWidth] = useState(0);
  if (photoUri && /^(file|ph|content|https?|blob|data):/.test(photoUri)) {
    return (
      <View style={[s.idImage, { backgroundColor: '#fff' }]}>
        <Image source={{ uri: photoUri }} resizeMode="contain" accessibilityLabel={`${user.name} 학생증 사진`} style={s.idFill} />
      </View>
    );
  }
  const H = width / (900 / 560);
  const k = H / 230;
  const W = 336 * k;
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessible accessibilityLabel={`${user.name} 학생증 사진`} style={[s.idImage, { backgroundColor: '#fff' }]}>
      {width ? (
        <View style={[s.hyCrop, { left: (width - W) / 2, width: W }]}>
          <View style={[s.hyBlue, { height: 196 * k }]} />
          <View style={[s.hyHandle, { top: 12 * k, left: 150 * k, width: 36 * k, height: 4 * k, borderRadius: 2 * k }]} />
          <Text style={[s.hyName, { top: 42 * k, fontSize: 19 * k, lineHeight: 23 * k }]}>{user.name} ({user.studentNumber})</Text>
          <Text style={[s.hyMeta, { top: 74 * k, fontSize: 13 * k, lineHeight: 16 * k }]}>컴퓨터공학부, 재학 2학년</Text>
          <View style={[s.hyFace, { top: 122 * k, left: 116 * k, width: 104 * k, height: 104 * k, borderRadius: 52 * k, borderWidth: 4 * k }]}>
            <View style={[s.hyFacePart, { left: 29 * k, top: 18 * k, width: 38 * k, height: 38 * k, borderRadius: 19 * k }]} />
            <View style={[s.hyFacePart, { left: 10 * k, top: 62 * k, width: 76 * k, height: 64 * k, borderRadius: 38 * k }]} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

export function AdminStudentDetail({ route }) {
  const { state, currentUser, run, policy } = useApp();
  const token = getToken(state, currentUser);
  const userId = route.params?.userId;
  const [serverUser, setServerUser] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  const localUser = !token ? state.users.find((x) => x.id === userId) : null;
  const u = token ? serverUser : localUser;
  const [name, setName] = useState(localUser?.name || '');
  const [number, setNumber] = useState(localUser?.studentNumber || '');
  const [reason, setReason] = useState('');

  useFocusEffect(useCallback(() => {
    if (!token || !userId) return;
    let active = true;
    setLoading(true);
    setError('');
    adminApi.getStudentDetail(token, userId).then((data) => {
      if (!active) return;
      setServerUser(data);
      setName(data?.name || '');
      setNumber(data?.studentNumber || '');
    }).catch((e) => {
      if (active) setError(e.message || '학생 정보를 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [token, userId, reload]));

  if (token && loading && !u) return <Screen><Lead>학생 정보를 불러오는 중입니다.</Lead></Screen>;
  if (token && error && !u) return <Screen><Banner tone="danger" text={error} /><Button title="다시 불러오기" onPress={() => setReload((n) => n + 1)} /></Screen>;
  if (!u) return <Screen><Empty title="학생을 찾을 수 없습니다" /></Screen>;

  const hasPhoto = !!(u.studentIdImageUrl || u.studentIdPhoto);
  const isPending = String(u.approval || '').toUpperCase() === 'PENDING';

  const update = async (approval) => {
    if (approval === 'rejected' && !reason.trim()) { Alert.alert('반려 사유를 입력해 주세요'); return; }
    try {
      if (token) {
        if (approval === 'approved') await adminApi.approveStudent(token, u.id);
        else await adminApi.rejectStudent(token, u.id, { reason: reason.trim() });
        setReason('');
        setReload((n) => n + 1);
        Alert.alert('처리 완료', approval === 'approved' ? '학생증을 승인했습니다.' : '학생증을 반려했습니다.');
        return;
      }
      run((prev) => {
        const n = policy.clone(prev);
        const target = n.users.find((x) => x.id === u.id);
        target.approval = approval;
        target.rejectReason = approval === 'rejected' ? reason.trim() : '';
        target.studentIdPhoto = null;
        policy.notify(n, u.id, approval === 'approved' ? '계정 승인' : '학생증 재제출 필요', target.rejectReason || '이제 대여를 신청할 수 있습니다.', 'ACCOUNT');
        return n;
      });
    } catch (e) {
      Alert.alert('처리 실패', e.message);
    }
  };

  const save = async () => {
    if (!name.trim() || !number.trim() || (!token && state.users.some((x) => x.id !== u.id && x.studentNumber === number.trim()))) {
      Alert.alert('이름 또는 학번을 확인해 주세요');
      return;
    }
    try {
      if (token) {
        await adminApi.updateStudent(token, u.id, { name: name.trim(), studentNumber: number.trim() });
        setReload((n) => n + 1);
        Alert.alert('저장되었습니다');
        return;
      }
      run((prev) => ({ ...prev, users: prev.users.map((x) => (x.id === u.id ? { ...x, name: name.trim(), studentNumber: number.trim() } : x)) }));
      Alert.alert('저장되었습니다');
    } catch (e) {
      Alert.alert('저장 실패', e.message);
    }
  };

  const revoke = async (w) => {
    try {
      if (token) {
        await adminApi.revokeWarning(token, w.id, { reason: '관리자 검토 후 철회' });
        setReload((n) => n + 1);
        return;
      }
      run((x) => policy.revokeWarning(x, w.id, currentUser.id, '관리자 검토 후 철회'));
    } catch (e) {
      Alert.alert('철회 실패', e.message);
    }
  };

  const warnings = token
    ? (u.activeWarnings || u.warnings || []).filter((w) => !w.revoked && !w.revokedAt && !(w.expiresAt && new Date(w.expiresAt) <= new Date()))
    : policy.activeWarnings(state, u.id);

  return (
    <Screen>
      <Title>{u.name || '이름 미입력'}</Title>
      <Banner text={`${u.email} · ${{ NONE: '학생증 미제출', PENDING: '학생증 승인 대기', APPROVED: '승인', REJECTED: '반려', none: '학생증 미제출', pending: '학생증 승인 대기', approved: '승인', rejected: '반려' }[u.approval] || u.approval} · 학생증 사진 ${hasPhoto ? '있음' : '없음'}`} />
      {hasPhoto ? <Section title="제출한 학생증"><Card style={s.idCard}><StudentIdPhoto user={u} /></Card></Section> : null}
      {isPending ? (
        <Section title="학생증 심사">
          <Button title="승인" onPress={() => update('approved')} />
          <Field label="반려 사유" value={reason} onChangeText={setReason} multiline />
          <Button title="사유와 함께 반려" kind="danger" onPress={() => update('rejected')} />
        </Section>
      ) : null}
      <Section title="학생 정보 수정">
        <Field label="이름" value={name} onChangeText={setName} />
        <Field label="학번" value={number} onChangeText={setNumber} />
        <Button title="정보 저장" kind="secondary" onPress={save} />
      </Section>
      <Section title={`유효 경고 ${warnings.length}회`}>
        {suspOf(u).untilReturn ? (
          <Banner tone="danger" text="보유 기기를 모두 반납하면 6개월 정지가 시작됩니다." />
        ) : suspOf(u).until ? (
          <Banner tone="danger" text={`정지 해제 예정: ${formatDate(suspOf(u).until)}`} />
        ) : null}
        <View style={s.rowList}>
          {warnings.length ? warnings.map((w) => (
            <Card key={w.id} style={s.card}>
              <Text style={s.heading}>
                {WARNING_KIND[w.kind] || w.kind || w.reason || '경고'}{token ? (w.modelName ? ` · ${w.modelName}` : '') : ' · ' + ( (state.models.find((m) => m.id === state.bookings.find((b) => b.id === w.bookingId)?.modelId)?.name || '기존 기록'))}
              </Text>
              <Text style={s.meta}>{w.createdAt ? formatDate(w.createdAt) : ''}{w.expiresAt ? ` · 만료 ${formatDate(w.expiresAt)}` : ''}</Text>
              <Button title="경고 철회" kind="secondary" onPress={() => confirm('경고 철회', '이 경고만 철회합니다.', () => revoke(w))} />
            </Card>
          )) : <Empty title="경고가 없습니다" />}
        </View>
      </Section>
    </Screen>
  );
}

export function AdminEquipmentScreen({ navigation }) {
  const { state, currentUser } = useApp();
  const token = getToken(state, currentUser);
  const [q, setQ] = useState('');
  const [serverModels, setServerModels] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useFocusEffect(useCallback(() => {
    if (!token) return;
    let active = true;
    setLoading(true);
    setError('');
    adminApi.getModels(token, { page: 0, size: 100 }).then((data) => {
      if (active) setServerModels(asList(data));
    }).catch((e) => {
      if (active) setError(e.message || '기자재 목록을 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [token, reload]));

  const rawModels = token ? serverModels : state.models;
  const filtered = rawModels.filter((m) => `${m.name || ''} ${m.category || ''}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <Screen>
      <Title subtitle={`${rawModels.length}개 모델`}>기자재 관리</Title>
      <Button title="새 모델 추가" onPress={() => navigation.navigate('AdminModelEdit', {})} />
      <Field label="모델 검색" value={q} onChangeText={setQ} />
      {token && error ? (
        <>
          <Banner tone="danger" text={error} />
          <Button title="다시 불러오기" onPress={() => setReload((n) => n + 1)} />
        </>
      ) : null}
      {token && loading && !filtered.length ? (
        <Lead>기자재 목록을 불러오는 중입니다.</Lead>
      ) : (
        <View style={s.modelList}>
          {filtered.map((m) => {
            const normalCount = token
              ? (m.availableUnits ?? m.normalUnits ?? m.normalCount ?? (m.units ? m.units.filter((u) => u.condition === 'NORMAL').length : 0))
              : m.units.filter((u) => u.condition === 'NORMAL').length;
            const totalCount = token ? (m.totalUnits ?? m.quantity ?? m.units?.length ?? 0) : m.units.length;
            return (
              <Card key={m.id} style={s.modelRow} onPress={() => navigation.navigate('AdminModelEdit', { modelId: m.id })}>
                <EquipmentImage model={token ? { ...m, imageId: null } : m} uri={token ? toFullUrl(m.thumbnailUrl) : undefined} style={s.modelImage} />
                <View style={s.modelText}>
                  <Text style={s.modelCategory}>{m.category}</Text>
                  <Text style={s.modelName} numberOfLines={2}>{m.name}</Text>
                  <Text style={s.modelMeta}>{token ? `정상 ${normalCount}대` : `정상 ${normalCount}/${totalCount}대`}{token ? (m.location ? ` · ${m.location}` : '') : ` · ${m.source === 'demo' ? '직접 등록' : '학교 자료'}`}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={c.muted} />
              </Card>
            );
          })}
        </View>
      )}
    </Screen>
  );
}

export function AdminModelEdit({ route, navigation }) {
  const { state, currentUser, run, policy } = useApp();
  const token = getToken(state, currentUser);
  const modelId = route.params?.modelId;
  const localModel = !token ? state.models.find((x) => x.id === modelId) : null;
  const [serverModel, setServerModel] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  const m = token ? serverModel : localModel;
  const [name, setName] = useState(localModel?.name || '');
  const [category, setCategory] = useState(localModel?.category || '');
  const [maker, setMaker] = useState(localModel?.manufacturer || '');
  const [purpose, setPurpose] = useState(localModel?.purpose || '');
  const [spec, setSpec] = useState(localModel?.spec || '');
  const [location, setLocation] = useState(localModel?.location || '');
  const [contact, setContact] = useState(localModel?.contact || '');
  const [time, setTime] = useState(localModel?.operatingTime || '09:00~20:00');
  const [type, setType] = useState(isLongTerm(localModel?.rentalType) ? '장기' : '일반');
  const [multi, setMulti] = useState(!!localModel?.multiDay);
  const [carry, setCarry] = useState(!!localModel?.carryOut);
  const [unitCode, setUnitCode] = useState('');
  const [unitNames, setUnitNames] = useState({});
  const [uploading, setUploading] = useState(false);

  useFocusEffect(useCallback(() => {
    if (!token || !modelId) return;
    let active = true;
    setLoading(true);
    setError('');
    adminApi.getModelDetail(token, modelId).then((data) => {
      if (!active) return;
      setServerModel(data);
      setName(data?.name || '');
      setCategory(data?.category || '');
      setMaker(data?.manufacturer || '');
      setPurpose(data?.purpose || '');
      setSpec(data?.spec || '');
      setLocation(data?.location || '');
      setContact(data?.contact || '');
      const opTime = data?.operatingTime || (data?.openTime && data?.closeTime ? `${data.openTime}~${data.closeTime}` : '09:00~20:00');
      setTime(opTime);
      setType(isLongTerm(data?.rentalType) ? '장기' : '일반');
      setMulti(!!data?.multiDay);
      setCarry(!!data?.carryOut);
    }).catch((e) => {
      if (active) setError(e.message || '모델 정보를 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [token, modelId, reload]));

  // 머리줄 제목을 '모델 수정'·'모델 추가'로 (본문에 같은 제목을 또 두지 않는다)
  useEffect(() => { navigation.setOptions({ title: modelId ? '모델 수정' : '모델 추가' }); }, [navigation, modelId]);

  if (token && modelId && loading && !m) return <Screen><Lead>모델 정보를 불러오는 중입니다.</Lead></Screen>;
  if (token && modelId && error && !m) return <Screen><Banner tone="danger" text={error} /><Button title="다시 불러오기" onPress={() => setReload((n) => n + 1)} /></Screen>;

  const save = async () => {
    if (!name.trim() || !category.trim() || !/^\d\d:\d\d~\d\d:\d\d$/.test(time) || time.split('~')[0] >= time.split('~')[1]) {
      Alert.alert('모델명, 분류와 운영 시간을 확인해 주세요');
      return;
    }
    if (token && !location.trim()) { Alert.alert('대여 장소를 입력해 주세요'); return; }
    // 서버가 받는 글자 수(ModelWriteRequest)
    const tooLong = [['분류', category, 20], ['모델명', name, 100], ['제조사', maker, 50], ['활용 목적', purpose, 200], ['사양', spec, 300], ['대여 장소', location, 100], ['연락처', contact, 30]]
      .find(([, v, max]) => v.trim().length > max);
    if (tooLong) { Alert.alert(`${tooLong[0]}은(는) ${tooLong[2]}자까지 입력할 수 있습니다`); return; }
    const [openTime, closeTime] = time.split('~');
    const data = {
      name: name.trim(),
      category: category.trim(),
      manufacturer: maker.trim(),
      purpose: purpose.trim(),
      spec: spec.trim() || null,
      location: location.trim(),
      contact: contact.trim(),
      operatingTime: time,
      openTime,
      closeTime,
      // 서버 대여 종류는 GENERAL·LONG_TERM. 대여 칸 간격은 필수라 기존 값(새 모델은 60분)을 보낸다
      rentalType: token ? (type === '장기' ? 'LONG_TERM' : 'GENERAL') : type,
      multiDay: multi,
      carryOut: carry,
      // 이 화면에 없는 칸은 기존 값을 그대로 보내서 저장할 때 지워지지 않게 한다
      ...(token ? { intervalMinutes: m?.intervalMinutes ?? 60, guide: m?.guide ?? null, purchaseYear: m?.purchaseYear ?? null, maxRentalDays: m?.maxRentalDays ?? null, maxRentalMinutes: m?.maxRentalMinutes ?? null } : {}),
    };
    try {
      if (token) {
        if (m) { await adminApi.updateModel(token, m.id, data); navigation.goBack(); return; }
        // 새 모델은 저장 뒤 바로 그 모델 화면으로 넘어가 사진·기기를 이어서 등록한다
        const created = await adminApi.createModel(token, data);
        if (created?.id) {
          navigation.replace('AdminModelEdit', { modelId: created.id });
          Alert.alert('모델을 추가했습니다', '이어서 사진과 개별 기기를 등록해 주세요.');
        } else navigation.goBack();
        return;
      }
      run((prev) => {
        let n = policy.clone(prev);
        if (m) {
          Object.assign(n.models.find((x) => x.id === m.id), data);
          if (m.operatingTime !== time) {
            for (const b of n.bookings.filter((b) => b.modelId === m.id && ['RESERVED', 'WAITING'].includes(b.status))) {
              n = policy.invalidateBookings(n, m.id, b.start, '운영 시간 변경', currentUser.id);
            }
          }
          policy.audit(n, 'MODEL_EDIT', m.id, currentUser.id);
        } else {
          const id = policy.id('model');
          n.models.push({ ...data, id, number: '추가', source: 'demo', purchaseYear: '', intervalMinutes: 60, quantity: 0, units: [], guide: '관리자가 추가한 모델입니다.', imageId: null });
          policy.audit(n, 'MODEL_ADD', id, currentUser.id);
        }
        return n;
      });
      navigation.goBack();
    } catch (e) {
      Alert.alert('저장 실패', e.message);
    }
  };

  const saveUnitName = async (unit) => {
    const value = (unitNames[unit.id] || '').trim();
    if (!value) { Alert.alert('기기명을 입력해 주세요'); return; }
    try {
      if (token) {
        await adminApi.updateUnit(token, unit.id, { name: value });
        setReload((n) => n + 1);
        return;
      }
      run((prev) => {
        const n = policy.clone(prev);
        n.models.find((x) => x.id === m.id).units.find((x) => x.id === unit.id).name = value;
        policy.audit(n, 'UNIT_EDIT', `${m.id}/${unit.id}`, currentUser.id);
        return n;
      });
    } catch (e) {
      Alert.alert('수정 실패', e.message);
    }
  };

  const updateCondition = async (unit, status) => {
    try {
      if (token) {
        await adminApi.updateUnit(token, unit.id, { condition: status });
        setReload((n) => n + 1);
        return;
      }
      run((prev) => {
        const n = policy.clone(prev);
        const target = n.models.find((x) => x.id === m.id).units.find((x) => x.id === unit.id);
        target.condition = status;
        policy.audit(n, 'UNIT_CONDITION', `${m.id}/${unit.id}/${status}`, currentUser.id);
        return policy.reduceCapacity(n, m.id, currentUser.id);
      });
    } catch (e) {
      Alert.alert('상태 변경 실패', e.message);
    }
  };

  const deleteUnit = (unit) => {
    if (!token && state.bookings.some((b) => b.modelId === m.id && b.unitId === unit.id && policy.HELD.includes(b.status))) {
      Alert.alert('삭제할 수 없습니다', '대여 중인 기기입니다.');
      return;
    }
    confirm('기기 삭제', unit.code || String(unit.id), async () => {
      try {
        if (token) {
          await adminApi.deleteUnit(token, unit.id);
          setReload((n) => n + 1);
          return;
        }
        run((prev) => {
          const n = policy.clone(prev);
          const model = n.models.find((x) => x.id === m.id);
          model.units = model.units.filter((x) => x.id !== unit.id);
          model.quantity = model.units.length;
          return policy.reduceCapacity(n, m.id, currentUser.id);
        });
      } catch (e) {
        Alert.alert('삭제 실패', e.message);
      }
    });
  };

  const addUnit = async () => {
    const code = unitCode.trim();
    if (!code || (!token && state.models.some((model) => model.units.some((u) => u.id === code)))) {
      Alert.alert('고유한 기기 번호를 입력해 주세요');
      return;
    }
    try {
      if (token) {
        await adminApi.createUnit(token, m.id, { code, name: `${m.name} ${(m.units?.length || 0) + 1}` });
        setUnitCode('');
        setReload((n) => n + 1);
        return;
      }
      run((prev) => {
        const n = policy.clone(prev);
        const model = n.models.find((x) => x.id === m.id);
        model.units.push({ id: code, name: `${model.name} ${model.units.length + 1}`, condition: 'NORMAL' });
        model.quantity = model.units.length;
        return n;
      });
      setUnitCode('');
    } catch (e) {
      Alert.alert('기기 추가 실패', e.message);
    }
  };

  const deleteModel = () => {
    if (!token && state.bookings.some((b) => b.modelId === m.id && policy.HELD.includes(b.status))) {
      Alert.alert('삭제할 수 없습니다', '대여 중인 기기가 있습니다.');
      return;
    }
    confirm('모델 운영 종료', '기존 기록은 보관하고 미래 예약은 경고 없이 취소합니다.', async () => {
      try {
        if (token) {
          await adminApi.archiveModel(token, m.id);
          navigation.goBack();
          return;
        }
        run((prev) => policy.archiveModel(prev, m.id, currentUser.id));
        navigation.goBack();
      } catch (e) {
        Alert.alert('처리 실패', e.message);
      }
    });
  };

  // 모델 사진 올리기: 앨범에서 고른 사진을 서버에 올리고 모델 정보를 다시 불러온다(서버 기준 모델당 3장, 장당 10MB, JPG·PNG)
  const addPhoto = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
      const a = res.canceled ? null : res.assets?.[0];
      if (!a?.uri) return;
      const form = new FormData();
      if (Platform.OS === 'web') {
        const file = a.file || await (await fetch(a.uri)).blob();
        form.append('image', file, a.fileName || 'photo.jpg');
      } else {
        const png = a.mimeType === 'image/png' || /\.png$/i.test(a.uri);
        form.append('image', new File(a.uri), a.fileName || (png ? 'photo.png' : 'photo.jpg'));
      }
      setUploading(true);
      await adminApi.uploadModelImages(token, m.id, form);
      setReload((n) => n + 1);
    } catch (e) {
      Alert.alert('사진을 올리지 못했습니다', e.message || '사진 형식(JPG·PNG)과 크기(10MB 이하)를 확인해 주세요.');
    } finally {
      setUploading(false);
    }
  };

  const units = m?.units || [];
  const imageUrls = token ? (m?.imageUrls || (m?.thumbnailUrl ? [m.thumbnailUrl] : [])) : [];

  return (
    <Screen>
      {token && imageUrls.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.imageRow}>
          {imageUrls.map((url, idx) => (
            <EquipmentImage key={`${url}-${idx}`} model={{ ...m, imageId: null }} uri={toFullUrl(url)} style={s.editImage} />
          ))}
        </ScrollView>
      ) : null}
      {token && m ? (
        imageUrls.length >= 3
          ? <Lead>모델 사진은 3장까지 올릴 수 있습니다.</Lead>
          : <Button title={uploading ? '사진 올리는 중...' : `사진 추가 (${imageUrls.length}/3)`} kind="secondary" icon="image-outline" compact disabled={uploading} onPress={addPhoto} />
      ) : null}
      <Field label="모델명" value={name} onChangeText={setName} />
      <Field label="분류" value={category} onChangeText={setCategory} />
      <Field label="제조사" value={maker} onChangeText={setMaker} />
      <Field label="활용 목적" value={purpose} onChangeText={setPurpose} multiline />
      <Field label="사양" note="제조사 공개 사양 · 300자까지" value={spec} onChangeText={setSpec} placeholder="예: 2420만 화소, 4K 30p, 약 500g" multiline maxLength={300} />
      <Field label="대여 장소" value={location} onChangeText={setLocation} />
      <Field label="연락처" value={contact} onChangeText={setContact} />
      <TimeRangeField label="운영 시간" value={time} onChange={setTime} />
      <Button title={`대여 방식: ${type}`} kind="secondary" onPress={() => setType(type === '일반' ? '장기' : '일반')} />
      <Button title={`여러 날 대여: ${multi ? '예' : '아니오'}`} kind="secondary" onPress={() => setMulti(!multi)} />
      <Button title={`반출: ${carry ? '가능' : '불가'}`} kind="secondary" onPress={() => setCarry(!carry)} />
      <Button title="모델 저장" onPress={save} />
      {m ? (
        <Section title={`개별 기기 ${units.length}대`}>
          <Field label="새 기기 번호" value={unitCode} onChangeText={setUnitCode} />
          <Button title="기기 추가" kind="secondary" onPress={addUnit} />
          <View style={s.rowList}>
            {units.map((u) => {
              const uCode = u.code || u.unitCode || u.id;
              return (
                <Card key={u.id} style={s.card}>
                  <Text style={s.heading}>{u.name}</Text>
                  <Text style={s.meta}>{uCode} · {CONDITION_LABEL[u.condition] || u.condition}</Text>
                  <Field label="기기명 수정" value={unitNames[u.id] ?? u.name} onChangeText={(v) => setUnitNames((x) => ({ ...x, [u.id]: v }))} />
                  {unitNames[u.id] && unitNames[u.id] !== u.name ? <Button title="기기명 저장" kind="secondary" onPress={() => saveUnitName(u)} /> : null}
                  <View style={s.row}>
                    {['NORMAL', 'INSPECTION', 'DAMAGED'].map((x) => (
                      <Button key={x} title={x === 'NORMAL' ? '정상' : x === 'INSPECTION' ? '점검' : '훼손'} kind={u.condition === x ? 'primary' : 'secondary'} compact style={s.third} onPress={() => updateCondition(u, x)} />
                    ))}
                  </View>
                  <Button title="기기 삭제" kind="quiet" onPress={() => deleteUnit(u)} />
                </Card>
              );
            })}
          </View>
          <Button title="모델 운영 종료" kind="danger" onPress={deleteModel} />
        </Section>
      ) : null}
    </Screen>
  );
}

export function AdminNoticesScreen({ navigation }) {
  const { state, currentUser } = useApp();
  const token = getToken(state, currentUser);
  const [serverNotices, setServerNotices] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useFocusEffect(useCallback(() => {
    if (!token) return;
    let active = true;
    setLoading(true);
    setError('');
    allPages((page) => adminApi.getNotices(token, { page, size: 100 })).then((items) => {
      if (active) setServerNotices(items);
    }).catch((e) => {
      if (active) setError(e.message || '알림 목록을 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [token, reload]));

  const notices = token ? serverNotices : state.notices;

  return (
    <Screen>
      <Button title="새 알림 작성" onPress={() => navigation.navigate('AdminNoticeEdit', {})} />
      {token && error ? (
        <>
          <Banner tone="danger" text={error} />
          <Button title="다시 불러오기" onPress={() => setReload((n) => n + 1)} />
        </>
      ) : null}
      {token && loading && !notices.length ? (
        <Lead>알림 목록을 불러오는 중입니다.</Lead>
      ) : (
        <View style={s.rowList}>
          {notices.length ? notices.map((n) => (
            <Card key={n.id} style={s.card} onPress={() => navigation.navigate('AdminNoticeEdit', { id: n.id, notice: n })}>
              <Text style={s.heading}>{n.title}</Text>
              <Text style={s.meta}>{formatDate(n.updatedAt || n.createdAt)}</Text>
            </Card>
          )) : <Empty title="작성한 알림이 없습니다" />}
        </View>
      )}
    </Screen>
  );
}

export function AdminNoticeEdit({ route, navigation }) {
  const { state, run, policy, currentUser } = useApp();
  const token = getToken(state, currentUser);
  const noticeId = route.params?.id;
  const passed = route.params?.notice;
  const localNotice = !token ? state.notices.find((x) => x.id === noticeId) : null;
  const [serverNotice, setServerNotice] = useState(passed || null);
  const [loading, setLoading] = useState(false);

  const n = token ? serverNotice : localNotice;
  const [title, setTitle] = useState(n?.title || '');
  const [body, setBody] = useState(n?.body || n?.content || '');

  useEffect(() => {
    navigation.setOptions({ title: noticeId ? '알림 수정' : '새 알림' });
  }, [navigation, noticeId]);

  useFocusEffect(useCallback(() => {
    if (!token || !noticeId || passed) return;
    let active = true;
    setLoading(true);
    allPages((page) => adminApi.getNotices(token, { page, size: 100 })).then((items) => {
      if (!active) return;
      const found = items.find((x) => String(x.id) === String(noticeId));
      if (found) {
        setServerNotice(found);
        setTitle(found.title || '');
        setBody(found.body || found.content || '');
      }
    }).catch(() => {}).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [token, noticeId, passed]));

  const save = async () => {
    if (!title.trim() || !body.trim()) { Alert.alert('제목과 내용을 입력해 주세요'); return; }
    try {
      if (token) {
        if (noticeId) await adminApi.updateNotice(token, noticeId, { title: title.trim(), body: body.trim() });
        else await adminApi.createNotice(token, { title: title.trim(), body: body.trim() });
        navigation.goBack();
        return;
      }
      run((prev) => {
        const next = policy.clone(prev);
        const now = new Date().toISOString();
        if (n) {
          Object.assign(next.notices.find((x) => x.id === n.id), { title: title.trim(), body: body.trim(), updatedAt: now });
        } else {
          next.notices.unshift({ id: policy.id('notice'), title: title.trim(), body: body.trim(), createdAt: now, updatedAt: now });
          next.users.filter((u) => u.role === 'student' && u.approval === 'approved').forEach((u) => policy.notify(next, u.id, title.trim(), body.trim(), 'NOTICE'));
        }
        policy.audit(next, n ? 'NOTICE_EDIT' : 'NOTICE_ADD', title, currentUser.id);
        return next;
      });
      navigation.goBack();
    } catch (e) {
      Alert.alert('저장 실패', e.message);
    }
  };

  const remove = () => confirm('알림 삭제', title || n?.title || '', async () => {
    try {
      if (token) {
        await adminApi.deleteNotice(token, noticeId);
        navigation.goBack();
        return;
      }
      run((prev) => ({ ...prev, notices: prev.notices.filter((x) => x.id !== n.id) }));
      navigation.goBack();
    } catch (e) {
      Alert.alert('삭제 실패', e.message);
    }
  });

  if (token && loading && !n) return <Screen><Lead>알림 내용을 불러오는 중입니다.</Lead></Screen>;

  return (
    <Screen>
      <Field label="제목" value={title} onChangeText={setTitle} />
      <Field label="내용" value={body} onChangeText={setBody} multiline />
      <Button title="저장" onPress={save} />
      {noticeId ? <Button title="알림 삭제" kind="danger" onPress={remove} /> : null}
    </Screen>
  );
}

export function AdminStatsScreen() {
  const { state, currentUser, policy } = useApp();
  const token = getToken(state, currentUser);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  const today = new Date();
  const fromStr = dateYmd(new Date(today.getFullYear(), today.getMonth(), 1));
  const toStr = dateYmd(today);

  useFocusEffect(useCallback(() => {
    if (!token) return;
    let active = true;
    setLoading(true);
    setError('');
    adminApi.getStats(token, { from: fromStr, to: toStr }).then((data) => {
      if (active) setStats(data);
    }).catch((e) => {
      if (active) setError(e.message || '이용 통계를 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [token, fromStr, toStr, reload]));

  const statuses = ['RESERVED', 'RENTING', 'RETURNED', 'CANCELLED', 'NO_SHOW'];

  if (token) {
    const byStatus = stats?.byStatus || stats?.statusCounts || stats?.rentalCounts || {};
    const statusCount = (key) => byStatus[key] ?? stats?.[key.toLowerCase()] ?? 0;
    const max = Math.max(1, ...statuses.map(statusCount));
    return (
      <Screen>
        <Lead>{fromStr} ~ {toStr} 기간의 이용 통계입니다.</Lead>
        {error ? (
          <>
            <Banner tone="danger" text={error} />
            <Button title="다시 불러오기" onPress={() => setReload((n) => n + 1)} />
          </>
        ) : null}
        {loading && !stats ? (
          <Lead>통계를 불러오는 중입니다.</Lead>
        ) : stats ? (
          <>
            <Section title="대여 상태별 건수">
              <Card>
                {statuses.map((x) => {
                  const n = statusCount(x);
                  return (
                    <View key={x} style={s.statRow}>
                      <Text style={s.statLabel}>{statusLabel[x]}</Text>
                      <View style={s.statTrack}><View style={[s.statBar, { width: `${Math.max(n ? 5 : 0, (n / max) * 100)}%` }]} /></View>
                      <Text style={s.statNumber}>{n}</Text>
                    </View>
                  );
                })}
              </Card>
            </Section>
            <Section title="운영 요약">
              <Card>
                {[
                  ['전체 대여', stats.totalRentals ?? statuses.reduce((a, k) => a + statusCount(k), 0)],
                  ['전체 모델', stats.models ?? stats.totalModels ?? stats.modelCount ?? '-'],
                  ['정상 기기', stats.normalUnits ?? stats.availableUnits ?? '-'],
                  ['학생증 승인 대기', stats.pendingStudents ?? '-'],
                  ['답변 대기 문의', stats.unansweredInquiries ?? '-'],
                  ['답변 대기 구매 요청', stats.unansweredPurchaseRequests ?? '-'],
                  ['유효 경고', stats.activeWarnings ?? '-'],
                ].map(([k, n]) => (
                  <View key={k} style={s.statRow}><Text style={s.summaryLabel} numberOfLines={1}>{k}</Text><Text style={s.statNumber}>{n}</Text></View>
                ))}
              </Card>
            </Section>
          </>
        ) : null}
      </Screen>
    );
  }

  const max = Math.max(1, ...statuses.map((x) => state.bookings.filter((b) => b.status === x).length));
  return (
    <Screen>
      <Lead>현재 로컬 기록에서 계산됩니다.</Lead>
      <Section title="대여 상태별 건수">
        <Card>
          {statuses.map((x) => {
            const n = state.bookings.filter((b) => b.status === x).length;
            return (
              <View key={x} style={s.statRow}>
                <Text style={s.statLabel}>{statusLabel[x]}</Text>
                <View style={s.statTrack}><View style={[s.statBar, { width: `${Math.max(n ? 5 : 0, (n / max) * 100)}%` }]} /></View>
                <Text style={s.statNumber}>{n}</Text>
              </View>
            );
          })}
        </Card>
      </Section>
      <Section title="운영 요약">
        <Card>
          {[
            ['전체 모델', state.models.length],
            ['정상 기기', state.models.reduce((a, m) => a + m.units.filter((u) => u.condition === 'NORMAL').length, 0)],
            ['학생증 승인 대기', state.users.filter((u) => u.approval === 'pending').length],
            ['답변 대기 문의', state.inquiries.filter((x) => !x.response).length],
            ['답변 대기 구매 요청', state.purchases.filter((x) => !x.response).length],
            ['유효 경고', state.users.reduce((n, u) => n + policy.activeWarnings(state, u.id).length, 0)],
          ].map(([k, n]) => (
            <View key={k} style={s.statRow}><Text style={s.summaryLabel} numberOfLines={1}>{k}</Text><Text style={s.statNumber}>{n}</Text></View>
          ))}
        </Card>
      </Section>
    </Screen>
  );
}

export function AdminRequestsScreen({ route }) {
  const { state, currentUser, run, policy } = useApp();
  const token = getToken(state, currentUser);
  const [type, setType] = useState(route?.params?.type || 'inquiries');
  const [responses, setResponses] = useState({});
  const [serverRecords, setServerRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (route?.params?.type) setType(route.params.type);
  }, [route?.params?.type, route?.params?.targetId]);

  useFocusEffect(useCallback(() => {
    if (!token) return;
    let active = true;
    setLoading(true);
    setError('');
    const fetcher = allPages((page) => (type === 'inquiries'
      ? adminApi.getInquiries(token, { page, size: 100 })
      : adminApi.getPurchaseRequests(token, { page, size: 100 })));
    fetcher.then((items) => {
      if (active) setServerRecords(items);
    }).catch((e) => {
      if (active) setError(e.message || '요청 목록을 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [token, type, reload]));

  const records = token ? serverRecords : state[type];

  const answer = async (x) => {
    if (!responses[x.id]?.trim()) { Alert.alert('답변을 입력해 주세요'); return; }
    try {
      if (token) {
        if (type === 'inquiries') await adminApi.answerInquiry(token, x.id, { response: responses[x.id].trim() });
        else await adminApi.answerPurchaseRequest(token, x.id, { response: responses[x.id].trim() });
        setResponses((p) => ({ ...p, [x.id]: '' }));
        setReload((n) => n + 1);
        Alert.alert('답변 등록 완료', '학생에게 알림을 보냈습니다.');
        return;
      }
      run((prev) => {
        const n = policy.clone(prev);
        const item = n[type].find((y) => y.id === x.id);
        item.response = responses[x.id].trim();
        item.respondedAt = new Date().toISOString();
        policy.notify(n, x.userId, '관리자 답변 등록', item.title, 'RESPONSE', x.id);
        return n;
      });
      Alert.alert('답변 등록 완료', '학생에게 알림을 보냈습니다.');
    } catch (e) {
      Alert.alert('답변 등록 실패', e.message);
    }
  };

  return (
    <Screen>
      <View style={s.row}>
        <Button title="문의" kind={type === 'inquiries' ? 'primary' : 'secondary'} style={s.half} onPress={() => setType('inquiries')} />
        <Button title="구매 요청" kind={type === 'purchases' ? 'primary' : 'secondary'} style={s.half} onPress={() => setType('purchases')} />
      </View>
      {token && error ? (
        <>
          <Banner tone="danger" text={error} />
          <Button title="다시 불러오기" onPress={() => setReload((n) => n + 1)} />
        </>
      ) : null}
      {token && loading && !records.length ? (
        <Lead>요청 목록을 불러오는 중입니다.</Lead>
      ) : (
        <View style={s.rowList}>
          {records.length ? records.map((x) => {
            const author = token ? (x.studentName || x.userName || x.authorName || '탈퇴 회원') : (state.users.find((u) => u.id === x.userId)?.name || '탈퇴 회원');
            const content = x.body || x.content || x.description || '';
            const reply = x.answer || x.response || '';
            return (
              <Card key={x.id} style={s.card}>
                <Text style={s.heading}>{x.title || x.modelName || '요청'}</Text>
                <Text style={s.meta}>{author} · {formatDate(x.createdAt)}</Text>
                <Text style={s.body}>{content}</Text>
                {reply ? (
                  <Banner text={`답변: ${reply}`} />
                ) : (
                  <>
                    <Field label="답변" value={responses[x.id] || ''} onChangeText={(v) => setResponses((p) => ({ ...p, [x.id]: v }))} multiline />
                    <Button title="답변 등록" onPress={() => answer(x)} />
                  </>
                )}
              </Card>
            );
          }) : <Empty title="접수된 요청이 없습니다" />}
        </View>
      )}
    </Screen>
  );
}

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
function useCancelPreview(state) {
  return (next) => next.bookings.filter((b) => b.status === 'CANCELLED' && state.bookings.find((x) => x.id === b.id)?.status !== 'CANCELLED').length;
}

export function AdminOperationsScreen({ navigation }) {
  const { state, currentUser, run, policy } = useApp();
  const token = getToken(state, currentUser);
  const [tab, setTab] = useState('holiday');
  const [offset, setOffset] = useState(0);
  const [picked, setPicked] = useState(null);
  const [reason, setReason] = useState('');
  const [q, setQ] = useState('');
  const [serverHolidays, setServerHolidays] = useState([]);
  const [serverModels, setServerModels] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const month = new Date(today.getFullYear(), today.getMonth() + offset, 1);
  const first = month.getDay();
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const fromStr = dateYmd(new Date(month.getFullYear(), month.getMonth(), 1));
  const toStr = dateYmd(new Date(month.getFullYear(), month.getMonth(), days));

  useFocusEffect(useCallback(() => {
    if (!token) return;
    let active = true;
    setLoading(true);
    setError('');
    if (tab === 'holiday') {
      adminApi.getHolidays(token, { from: fromStr, to: toStr }).then((data) => {
        // 화면이 쓰는 모양으로 맞춘다. 운영하기로 바꾼 공휴일(openOverride)은 휴무가 아니다
        if (active) setServerHolidays(asList(data).map((h) => ({ ...h, reason: h.name, kind: h.source === 'PUBLIC' ? 'public' : 'temp' })));
      }).catch((e) => {
        if (active) setError(e.message || '휴무일 목록을 불러오지 못했습니다.');
      }).finally(() => {
        if (active) setLoading(false);
      });
    } else {
      adminApi.getModels(token, { page: 0, size: 100 }).then((data) => {
        if (active) setServerModels(asList(data).filter((m) => !m.archived));
      }).catch((e) => {
        if (active) setError(e.message || '기자재 목록을 불러오지 못했습니다.');
      }).finally(() => {
        if (active) setLoading(false);
      });
    }
    return () => { active = false; };
  }, [token, tab, fromStr, toStr, reload]));

  const holidays = token ? serverHolidays.filter((h) => !h.openOverride) : state.holidays;
  const key = (d) => policy.dateKey(d);
  const holidayOf = (d) => holidays.find((h) => h.date === key(d));
  const openedPublic = (d) => (token ? serverHolidays.find((h) => h.date === key(d) && h.openOverride) : null);
  const prefix = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
  const weekday = (k) => ![0, 6].includes(new Date(`${k}T12:00:00`).getDay());
  const monthHolidays = holidays.filter((h) => String(h.date || '').startsWith(prefix) && weekday(h.date)).sort((a, b) => a.date.localeCompare(b.date));
  const cancelledBy = useCancelPreview(state);
  const open = (d) => { setPicked(d); setReason(holidayOf(d)?.reason || ''); };
  const isPublicHoliday = (h) => h?.kind === 'public' || String(h?.type || '').toUpperCase() === 'PUBLIC';

  const saveHoliday = () => {
    const k = key(picked);
    const why = reason.trim() || (picked && openedPublic(picked)?.name) || '운영 휴무';
    if (token) {
      const go = async () => {
        // 확인을 누르면 시트부터 닫고 저장은 뒤에서 한다(저장 1~2초 동안 시트가 남아 있던 문제)
        setPicked(null);
        try {
          await adminApi.addHoliday(token, { date: k, name: why });
          setReload((n) => n + 1);
        } catch (e) {
          Alert.alert('저장 실패', e.message);
        }
      };
      confirm('휴무 지정', `${formatDay(picked)}을(를) 휴무로 지정합니다. 해당 날짜의 예약은 취소되고 학생에게 알림이 갑니다.`, go);
      return;
    }
    const apply = (x) => {
      const n = policy.clone(x);
      const was = n.holidays.find((h) => h.date === k);
      n.holidays = [...n.holidays.filter((h) => h.date !== k), { date: k, reason: why, kind: was?.kind || 'temp' }];
      return policy.invalidateBookings(n, null, new Date(`${k}T12:00:00`), why, currentUser.id);
    };
    const n = cancelledBy(apply(state));
    const go = () => { run(apply); setPicked(null); };
    if (n) confirm('휴무 지정', `이 날 예약 ${n}건이 취소되고 학생에게 알림이 갑니다.`, go);
    else go();
  };

  const removeHoliday = async () => {
    const k = key(picked);
    const h = holidayOf(picked);
    try {
      if (token) {
        setPicked(null);
        if (isPublicHoliday(h)) await adminApi.openHoliday(token, k, {});
        else await adminApi.deleteHoliday(token, k);
        setReload((n) => n + 1);
        return;
      }
      run((x) => ({ ...x, holidays: x.holidays.filter((item) => item.date !== k) }));
      setPicked(null);
    } catch (e) {
      Alert.alert('처리 실패', e.message);
    }
  };

  const models = (token ? serverModels : state.models.filter((m) => !m.archived)).filter((m) => (m.name || '').toLowerCase().includes(q.trim().toLowerCase()));
  const pickedHoliday = picked ? holidayOf(picked) : null;

  return (
    <Screen>
      <Segmented accessibilityLabel="운영 설정 종류" options={[{ value: 'holiday', label: '휴무일' }, { value: 'hours', label: '운영 시간' }]} value={tab} onChange={setTab} />
      <Lead>{tab === 'holiday' ? '주말과 공휴일은 기본으로 쉽니다. 날짜를 눌러 임시 휴무를 지정하거나 공휴일에 운영하도록 바꿉니다.' : '기자재를 눌러 기본 운영 시간이나 특정 날짜의 시간을 바꿉니다.'}</Lead>
      {token && error ? (
        <>
          <Banner tone="danger" text={error} />
          <Button title="다시 불러오기" onPress={() => setReload((n) => n + 1)} />
        </>
      ) : null}
      {tab === 'holiday' ? (
        <>
          <Card>
            <View style={s.calHead}>
              <Pressable accessibilityRole="button" accessibilityLabel="이전 달" disabled={offset <= -12} onPress={() => setOffset((v) => v - 1)} hitSlop={8} style={({ pressed }) => [s.calArrow, pressed && s.calPressed, offset <= -12 && { opacity: 0.3 }]}>
                <Ionicons name="chevron-back" size={20} color={c.ink} />
              </Pressable>
              <Text style={s.heading}>{month.getFullYear()}년 {month.getMonth() + 1}월</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="다음 달" disabled={offset >= 12} onPress={() => setOffset((v) => v + 1)} hitSlop={8} style={({ pressed }) => [s.calArrow, pressed && s.calPressed, offset >= 12 && { opacity: 0.3 }]}>
                <Ionicons name="chevron-forward" size={20} color={c.ink} />
              </Pressable>
            </View>
            <View style={s.calGrid}>
              {WEEK.map((w) => <Text key={w} style={[s.calWeek, (w === '토' || w === '일') && s.calMuted]}>{w}</Text>)}
              {Array.from({ length: first }, (_, k) => <View key={`b${k}`} style={s.calDay} />)}
              {Array.from({ length: days }, (_, k) => {
                const d = new Date(month.getFullYear(), month.getMonth(), k + 1);
                const weekend = [0, 6].includes(d.getDay());
                const past = d < today;
                const h = holidayOf(d);
                const now = d.getTime() === today.getTime();
                return (
                  <Pressable key={k} accessibilityRole="button" accessibilityLabel={`${d.getMonth() + 1}월 ${k + 1}일${h ? ' 휴무' : ''}`} disabled={weekend || past} onPress={() => open(d)} style={({ pressed }) => [s.calDay, pressed && s.calPressed]}>
                    <View style={[s.calCell, h && s.calHoliday, now && s.calToday]}>
                      <Text style={[s.calText, (weekend || past) && s.calMuted, h && !weekend && s.calHolidayText, now && !h && s.calTodayText]}>{k + 1}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
            <View style={s.calLegend}>
              <Text style={s.calLegendHoliday}>15</Text><Text style={s.meta}>휴무일</Text>
              <View style={s.calTodaySwatch} /><Text style={s.meta}>오늘</Text>
              <Text style={s.calLegendClosed}>15</Text><Text style={s.meta}>주말·지난 날</Text>
            </View>
          </Card>
          <Section title={`${month.getMonth() + 1}월 평일 휴무 ${monthHolidays.length}일`}>
            {token && loading && !monthHolidays.length ? (
              <Lead>휴무일을 불러오는 중입니다.</Lead>
            ) : monthHolidays.length ? (
              <List>
                {monthHolidays.map((h) => (
                  <LinkRow key={h.date} title={formatDay(new Date(`${h.date}T12:00:00`))} subtitle={[isPublicHoliday(h) ? '공휴일' : '임시 휴무', h.reason].filter(Boolean).join(' · ')} onPress={() => open(new Date(`${h.date}T12:00:00`))} />
                ))}
              </List>
            ) : (
              <Text style={s.meta}>이 달에는 등록한 휴무일이 없습니다.</Text>
            )}
          </Section>
          <Sheet visible={!!picked} onClose={() => setPicked(null)} title={picked ? `${formatDay(picked)}${pickedHoliday ? (isPublicHoliday(pickedHoliday) ? ' · 공휴일' : ' · 임시 휴무') : picked && openedPublic(picked) ? ` · ${openedPublic(picked).name} (운영함)` : ''}` : ''}>
            {pickedHoliday && isPublicHoliday(pickedHoliday) ? null : picked && openedPublic(picked) ? (
              <Text style={s.meta}>공휴일이지만 운영하기로 바꾼 날입니다. 다시 쉬려면 아래 버튼을 누르세요.</Text>
            ) : <Field label="휴무 사유" value={reason} onChangeText={setReason} placeholder="예: 기자재실 정기 점검" />}
            {pickedHoliday && isPublicHoliday(pickedHoliday) ? null : <Button title={pickedHoliday ? '사유 저장' : picked && openedPublic(picked) ? '다시 휴무로' : '휴무로 지정'} onPress={saveHoliday} />}
            {pickedHoliday ? <Button title={isPublicHoliday(pickedHoliday) ? '이 날은 운영함 (공휴일 해제)' : '휴무 해제'} kind="secondary" onPress={removeHoliday} /> : null}
          </Sheet>
        </>
      ) : (
        <>
          <Field label="기자재 검색" value={q} onChangeText={setQ} placeholder="모델명" />
          {token && loading && !models.length ? (
            <Lead>기자재 목록을 불러오는 중입니다.</Lead>
          ) : (
            <View style={s.modelList}>
              {models.map((m) => {
                const base = !token ? state.hours.find((h) => h.modelId === m.id && !h.date) : null;
                const dated = !token ? state.hours.filter((h) => h.modelId === m.id && h.date && h.date >= key(today)) : [];
                const opStr = m.operatingTime || (m.openTime && m.closeTime ? `${m.openTime}~${m.closeTime}` : '09:00~20:00');
                return (
                  <Card key={m.id} style={s.modelRow} accessibilityLabel={`${m.name} 운영 시간`} onPress={() => navigation.navigate('AdminModelHours', { modelId: m.id })}>
                    <EquipmentImage model={token ? { ...m, imageId: null } : m} uri={token ? toFullUrl(m.thumbnailUrl) : undefined} style={s.modelImage} />
                    <View style={s.modelText}>
                      <Text style={s.modelCategory}>{m.category}</Text>
                      <Text style={s.modelName} numberOfLines={2}>{m.name}</Text>
                      <Text style={s.modelMeta}>기본 {base ? `${base.start}~${base.end} (변경됨)` : opStr}{dated.length ? ` · 날짜별 변경 ${dated.length}건` : ''}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={c.muted} />
                  </Card>
                );
              })}
            </View>
          )}
        </>
      )}
    </Screen>
  );
}

export function AdminModelHours({ route, navigation }) {
  const { state, currentUser, run, policy } = useApp();
  const token = getToken(state, currentUser);
  const modelId = route.params?.modelId;
  const [serverModel, setServerModel] = useState(null);
  const [serverHours, setServerHours] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [mode, setMode] = useState('base');
  const [date, setDate] = useState(null);
  const [hours, setHours] = useState('');

  useFocusEffect(useCallback(() => {
    if (!token || !modelId) return;
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      adminApi.getModelDetail(token, modelId),
      adminApi.getModelHours(token, modelId),
    ]).then(([mData, hData]) => {
      if (!active) return;
      setServerModel(mData);
      setServerHours(asList(hData));
    }).catch((e) => {
      if (active) setError(e.message || '운영 시간을 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [token, modelId, reload]));

  const m = token ? serverModel : state.models.find((x) => x.id === modelId);
  useEffect(() => { if (m) navigation.setOptions({ title: m.name }); }, [navigation, m?.name]);

  if (token && loading && !m) return <Screen><Lead>운영 시간을 불러오는 중입니다.</Lead></Screen>;
  if (token && error && !m) return <Screen><Banner tone="danger" text={error} /><Button title="다시 불러오기" onPress={() => setReload((n) => n + 1)} /></Screen>;
  if (!m) return <Screen><Empty title="기자재를 찾을 수 없습니다" /></Screen>;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const defaultOpTime = m.operatingTime || (m.openTime && m.closeTime ? `${m.openTime}~${m.closeTime}` : '09:00~20:00');
  const hourList = token
    ? serverHours.map((h) => ({ ...h, start: h.openTime || h.start, end: h.closeTime || h.end }))
    : state.hours.filter((h) => h.modelId === m.id);
  const base = hourList.find((h) => !h.date);
  const dated = hourList.filter((h) => h.date && h.date >= policy.dateKey(today)).sort((a, b) => a.date.localeCompare(b.date));
  const dates = Array.from({ length: 60 }, (_, k) => policy.addDays(today, k))
    .filter((d) => ![0, 6].includes(d.getDay()) && (token || !state.holidays.some((h) => h.date === policy.dateKey(d))))
    .map((d) => ({ value: policy.dateKey(d), label: formatDay(d) }));

  const current = mode === 'base'
    ? (base ? `${base.start}~${base.end}` : defaultOpTime)
    : date
      ? (() => {
          const found = dated.find((h) => h.date === date);
          if (found) return `${found.start}~${found.end}`;
          return base ? `${base.start}~${base.end}` : defaultOpTime;
        })()
      : '';

  const apply = (x, d, start, end) => {
    let n = policy.clone(x);
    n.hours = n.hours.filter((h) => !(h.modelId === m.id && (h.date || null) === (d || null)));
    n.hours.push({ modelId: m.id, date: d || null, start, end });
    if (d) n = policy.invalidateBookings(n, m.id, new Date(`${d}T12:00:00`), '운영 시간 변경', currentUser.id);
    else for (const b of n.bookings.filter((b) => b.modelId === m.id && ['RESERVED', 'WAITING'].includes(b.status))) n = policy.invalidateBookings(n, m.id, b.start, '운영 시간 변경', currentUser.id);
    return n;
  };

  const reset = async (d) => {
    try {
      if (token) {
        await adminApi.resetModelHours(token, m.id, d);
        setReload((n) => n + 1);
        return;
      }
      run((x) => policy.invalidateBookings({ ...x, hours: x.hours.filter((h) => !(h.modelId === m.id && h.date === d)) }, m.id, new Date(`${d}T12:00:00`), '운영 시간 변경', currentUser.id));
    } catch (e) {
      Alert.alert('처리 실패', e.message);
    }
  };

  const save = () => {
    if (mode === 'date' && !date) { Alert.alert('날짜를 골라 주세요'); return; }
    const value = hours || current;
    if (!value) { Alert.alert('시간을 골라 주세요'); return; }
    const [start, end] = value.split('~');
    if (token) {
      const go = async () => {
        try {
          await adminApi.updateModelHours(token, m.id, { date: mode === 'date' ? date : null, openTime: start, closeTime: end });
          setHours('');
          setReload((n) => n + 1);
          Alert.alert('저장했습니다', mode === 'date' ? `${formatDay(new Date(`${date}T12:00:00`))} ${start}~${end}` : `기본 운영 시간 ${start}~${end}`);
        } catch (e) {
          Alert.alert('저장 실패', e.message);
        }
      };
      confirm('운영 시간 변경', '운영 시간을 변경하면 새 시간에서 벗어나는 기존 예약이 취소될 수 있습니다.', go);
      return;
    }
    const f = (x) => apply(x, mode === 'date' ? date : null, start, end);
    const after = f(state);
    const gone = after.bookings.filter((b) => b.status === 'CANCELLED' && state.bookings.find((x) => x.id === b.id)?.status !== 'CANCELLED');
    const list = gone.map((b) => { const u = state.users.find((x) => x.id === b.userId); return `${u?.name || '탈퇴 회원'} · ${policy.whenText(b)}${u?.email ? ` · ${u.email}` : ''}`; }).join('\n');
    const go = () => {
      run(f);
      setHours('');
      if (gone.length) Alert.alert(`예약 ${gone.length}건이 취소되었습니다`, `아래 학생에게 직접 연락해 다른 시간으로 다시 예약할 수 있도록 안내해 주세요.\n\n${list}`);
      else Alert.alert('저장했습니다', mode === 'date' ? `${formatDay(new Date(`${date}T12:00:00`))} ${start}~${end}` : `기본 운영 시간 ${start}~${end}`);
    };
    if (gone.length) Alert.alert('운영 시간 변경', `이 변경으로 예약 ${gone.length}건이 취소되고 학생에게 취소 알림이 갑니다. 저장한 뒤 해당 학생에게 직접 연락해 다시 예약할 수 있도록 안내해 주세요.`, [{ text: '취소', style: 'cancel' }, { text: '변경하고 예약 취소', style: 'destructive', onPress: go }]);
    else go();
  };

  return (
    <Screen>
      <Card style={s.card}>
        <View style={s.row}><Text style={s.heading}>기본 운영 시간</Text><Text style={s.heading}>{base ? `${base.start}~${base.end}` : defaultOpTime}</Text></View>
      </Card>
      <Segmented accessibilityLabel="변경 범위" options={[{ value: 'base', label: '기본 시간 변경' }, { value: 'date', label: '특정 날짜만' }]} value={mode} onChange={(v) => { setMode(v); setHours(''); }} />
      {mode === 'date' ? <SelectField label="날짜" value={date} onChange={(v) => { setDate(v); setHours(''); }} placeholder="날짜를 고르세요" options={dates} /> : null}
      <TimeRangeField label="운영 시간" value={hours || current} onChange={setHours} />
      <Button title="저장" onPress={save} />
      <Section title={`날짜별 변경 ${dated.length}건`}>
        {dated.length ? (
          <List>
            {dated.map((h) => (
              <LinkRow key={h.date} title={formatDay(new Date(`${h.date}T12:00:00`))} subtitle={`${h.start}~${h.end} · 누르면 기본값으로`} icon="close-circle-outline" onPress={() => confirm('기본값으로 되돌리기', `${formatDay(new Date(`${h.date}T12:00:00`))}의 운영 시간을 기본값으로 되돌립니다.`, () => reset(h.date))} />
            ))}
          </List>
        ) : <Text style={s.meta}>날짜별로 바꾼 시간이 없습니다.</Text>}
      </Section>
    </Screen>
  );
}

// 서버 학생 정보는 정지를 suspension { suspended, until, untilReturn }으로 준다. 예시 데이터는 suspendedUntil·suspendedUntilReturn을 쓴다
const WARNING_KIND = { LATE: '반납 연체', NO_SHOW: '예약 미수령', DAMAGE: '기기 훼손' };
const suspOf = (u) => ({
  until: u?.suspension?.until ?? u?.suspendedUntil ?? null,
  untilReturn: !!(u?.suspension?.untilReturn ?? u?.suspendedUntilReturn),
  suspended: !!(u?.suspension?.suspended ?? u?.suspended ?? u?.suspendedUntil ?? u?.suspendedUntilReturn),
});
// 서버 관리 기록 문장에 섞인 영어 상태값(RESERVED -> CANCELLED 등)을 한국어로 바꿔 보여 준다
const AUDIT_WORDS = { RESERVED: '예약', RENTING: '대여 중', RETURNED: '반납 완료', CANCELLED: '취소', NO_SHOW: '미수령', WAITING: '앞 사용자 반납 대기', NORMAL: '정상', INSPECTION: '점검', DAMAGED: '파손', LOST: '분실', RETIRED: '폐기' };
const auditText = text => String(text).replace(/\b[A-Z_]{4,}\b/g, w => AUDIT_WORDS[w] || w).replace(/ ?-> ?/g, ' → ').replace(/^대여 (\d+):/, '대여 $1번:');
const AUDIT_LABEL = {
  CANCEL: '예약 취소', PICKUP: '예약자 대여 처리', WALK_IN: '현장 대여 처리', RETURN: '반납 처리', ARRIVED_WAITING: '도착 확인',
  DAMAGE_DISCOVERY: '파손 발견', DAMAGE_DISCOVERED: '파손 발견', NO_SHOW_CORRECTION: '미수령 정정',
  CORRECT_NO_SHOW: '미수령 정정', RETURN_CORRECTION: '반납 시각 정정', CORRECT_RETURN: '반납 시각 정정',
  UNIT_CONDITION: '기기 상태 변경', UNIT_EDIT: '기기 정보 수정', MODEL_ADD: '기자재 추가', MODEL_EDIT: '기자재 수정',
  MODEL_ARCHIVE: '기자재 보관 처리', CAPACITY: '대여 수량 변경', OPERATIONS: '운영 일정 변경',
  WARNING_REVOKE: '경고 취소', WITHDRAW: '회원 탈퇴', APPROVE_STAFF: '관리자 승인', REJECT_STAFF: '관리자 거절',
  APPROVE_STUDENT: '학생증 승인', REJECT_STUDENT: '학생증 반려', STUDENT_EDIT: '학생 정보 수정',
};
const AUDIT_ACTIONS_BY_KIND = {
  대여: 'PICKUP,WALK_IN,CANCEL,ARRIVED_WAITING,NO_SHOW_CORRECTION,CORRECT_NO_SHOW',
  반납: 'RETURN,RETURN_CORRECTION,CORRECT_RETURN,DAMAGE_DISCOVERY,DAMAGE_DISCOVERED',
  기기: 'UNIT_CONDITION,UNIT_EDIT,MODEL_ADD,MODEL_EDIT,MODEL_ARCHIVE,CAPACITY',
  운영: 'OPERATIONS',
  학생: 'WARNING_REVOKE,WITHDRAW,APPROVE_STUDENT,REJECT_STUDENT,STUDENT_EDIT',
  관리자: 'APPROVE_STAFF,REJECT_STAFF',
};
const CONDITION_LABEL = { NORMAL: '정상', DAMAGED: '파손', INSPECTION: '점검 중' };
function auditDetail(state, x) {
  const parts = String(x.detail || x.description || '').split('/').map((v) => v.trim()).filter(Boolean);
  const out = [];
  for (const v of parts) {
    const b = state.bookings.find((y) => y.id === v);
    if (b) { out.push(state.users.find((u) => u.id === b.userId)?.name || '탈퇴 회원', state.models.find((m) => m.id === b.modelId)?.name || '삭제된 기자재'); continue; }
    const m = state.models.find((y) => y.id === v);
    if (m) { out.push(m.name); continue; }
    const w = (state.warnings || []).find((y) => y.id === v);
    if (w) { out.push(state.users.find((u) => u.id === w.userId)?.name || '탈퇴 회원'); continue; }
    if (CONDITION_LABEL[v]) { out.push(x.action === 'RETURN' ? `${CONDITION_LABEL[v]} 반납` : CONDITION_LABEL[v]); continue; }
    const t = v.match(/^(실제 (?:수령|반납)) (\d{4}-\d{2}-\d{2}T[\d:.]+Z)$/);
    if (t) { out.push(`${t[1]} ${formatDate(t[2])}`); continue; }
    if (/^fixture-|^[a-z]+-[a-z0-9]+-[a-z0-9]{6}$/.test(v)) continue;
    out.push(v);
  }
  return out.join(' · ');
}
const AUDIT_GROUP = { PICKUP: '대여', WALK_IN: '대여', ARRIVED_WAITING: '대여', NO_SHOW_CORRECTION: '대여', RETURN: '반납', RETURN_CORRECTION: '반납', DAMAGE_DISCOVERY: '반납', UNIT_CONDITION: '기기', UNIT_EDIT: '기기', MODEL_ADD: '기기', MODEL_EDIT: '기기', MODEL_ARCHIVE: '기기', CAPACITY: '기기', OPERATIONS: '운영', WARNING_REVOKE: '학생', WITHDRAW: '학생', APPROVE_STAFF: '관리자', REJECT_STAFF: '관리자' };
const dayOf = (v) => { const d = new Date(v); d.setHours(0, 0, 0, 0); return d; };
const md = (d) => `${d.getMonth() + 1}월 ${d.getDate()}일`;

export function AdminAuditScreen() {
  const { state, currentUser } = useApp();
  const token = getToken(state, currentUser);
  const [kind, setKind] = useState('전체');
  const [range, setRange] = useState(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ start: null, end: null });
  const [offset, setOffset] = useState(0);
  const [serverLogs, setServerLogs] = useState([]);
  const [logPage, setLogPage] = useState({ page: 0, totalPages: 1 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const auditParams = (page) => {
    const params = { page, size: 100 };
    if (kind !== '전체' && AUDIT_ACTIONS_BY_KIND[kind]) params.actions = AUDIT_ACTIONS_BY_KIND[kind];
    if (range?.start) {
      params.from = dateYmd(range.start);
      params.to = dateYmd(range.end || range.start);
    }
    return params;
  };
  const loadMoreLogs = async () => {
    const params = auditParams(logPage.page + 1);
    try {
      setLoading(true);
      const data = await adminApi.getAuditLogs(token, params);
      setServerLogs((prev) => [...prev, ...asList(data).filter((x) => !prev.some((y) => y.id === x.id))]);
      setLogPage({ page: params.page, totalPages: data?.page?.totalPages ?? params.page + 1 });
    } catch (e) {
      Alert.alert('더 불러오지 못했습니다', e.message);
    } finally {
      setLoading(false);
    }
  };

  useFocusEffect(useCallback(() => {
    if (!token) return;
    let active = true;
    setLoading(true);
    setError('');
    adminApi.getAuditLogs(token, auditParams(0)).then((data) => {
      if (!active) return;
      setServerLogs(asList(data));
      setLogPage({ page: 0, totalPages: data?.page?.totalPages ?? 1 });
    }).catch((e) => {
      if (active) setError(e.message || '관리 기록을 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [token, kind, range, reload]));

  const today = dayOf(Date.now());
  const month = new Date(today.getFullYear(), today.getMonth() + offset, 1);
  const first = month.getDay();
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const sourceLogs = token ? serverLogs : state.audit;
  const atOf = (x) => x.createdAt || x.at;
  const logged = new Set(sourceLogs.map((x) => dayOf(atOf(x)).getTime()));
  const list = (token
    ? sourceLogs
    : sourceLogs.filter((x) => kind === '전체' || AUDIT_GROUP[x.action] === kind).filter((x) => { if (!range) return true; const d = dayOf(atOf(x)); return d >= range.start && d <= (range.end || range.start); })
  ).slice().sort((a, b) => new Date(atOf(b)) - new Date(atOf(a)));

  const groups = [];
  for (const x of list) {
    const k = dayOf(atOf(x)).getTime();
    const g = groups[groups.length - 1];
    if (g && g.k === k) g.items.push(x);
    else groups.push({ k, items: [x] });
  }

  const label = range ? (range.end && range.end.getTime() !== range.start.getTime() ? `${md(range.start)} ~ ${md(range.end)}` : md(range.start)) : '전체 기간';
  const openSheet = () => {
    setDraft(range ? { ...range } : { start: null, end: null });
    if (range) setOffset((range.start.getFullYear() - today.getFullYear()) * 12 + range.start.getMonth() - today.getMonth());
    setOpen(true);
  };
  const pick = (d) => setDraft((v) => (!v.start || v.end ? { start: d, end: null } : d < v.start ? { start: d, end: null } : { start: v.start, end: d }));
  const apply = () => { setRange(draft.start ? { start: draft.start, end: draft.end || draft.start } : null); setOpen(false); };
  const hint = !draft.start ? '시작일을 고르세요' : !draft.end ? `${md(draft.start)}부터, 종료일을 고르세요` : `${md(draft.start)} ~ ${md(draft.end)}`;

  return (
    <Screen>
      <Lead>관리자가 처리한 내역이 최근 순으로 남습니다.</Lead>
      <Pressable accessibilityRole="button" accessibilityLabel={`기간 ${label}`} onPress={openSheet} android_ripple={{ color: c.softPress }} style={({ pressed }) => [s.rangeField, pressed && s.calPressed]}>
        <Ionicons name="calendar-outline" size={20} color={c.primary} />
        <Text style={[s.rangeText, !range && s.rangeEmpty]}>{label}</Text>
        {range ? (
          <Pressable accessibilityRole="button" accessibilityLabel="기간 지우기" hitSlop={10} onPress={() => setRange(null)} style={({ pressed }) => [s.rangeClear, pressed && s.calPressed]}>
            <Ionicons name="close" size={18} color={c.muted} />
          </Pressable>
        ) : <Ionicons name="chevron-down" size={18} color={c.muted} />}
      </Pressable>
      <View style={s.chips}>
        {['전체', '대여', '반납', '기기', '운영', '학생', '관리자'].map((x) => (
          <Chip key={x} label={x} selected={kind === x} onPress={() => setKind(x)} />
        ))}
      </View>
      {token && error ? (
        <>
          <Banner tone="danger" text={error} />
          <Button title="다시 불러오기" onPress={() => setReload((n) => n + 1)} />
        </>
      ) : null}
      {token && loading && !groups.length ? (
        <Lead>관리 기록을 불러오는 중입니다.</Lead>
      ) : groups.length ? (
        groups.map((g) => (
          <View key={g.k} style={s.rowList}>
            <Text style={s.groupTitle}>{md(new Date(g.k))} ({WEEK[new Date(g.k).getDay()]})</Text>
            {g.items.map((x) => (
              <Card key={x.id} style={s.card}>
                <Text style={s.heading}>{AUDIT_LABEL[x.action] || x.action}</Text>
                <Text style={s.meta} numberOfLines={2}>{token ? auditText(x.summary || x.detail || x.description || '') : auditDetail(state, x)}</Text>
                <Text style={s.meta}>{token ? (x.actorName || '관리자') : (state.users.find((u) => u.id === x.actorId)?.name || '알 수 없음')} · {formatTime(atOf(x))}</Text>
              </Card>
            ))}
          </View>
        ))
      ) : (
        <Empty title={sourceLogs.length ? '이 조건에 맞는 기록이 없습니다' : '남은 기록이 없습니다'} body={sourceLogs.length ? '종류나 기간을 바꿔 보세요.' : '수령, 반납, 기기 상태 변경 같은 처리가 여기에 쌓입니다.'} />
      )}
      {token && logPage.page + 1 < logPage.totalPages ? <Button title={loading ? '불러오는 중...' : '이전 기록 더 보기'} kind="secondary" disabled={loading} onPress={loadMoreLogs} /> : null}
      <Sheet visible={open} onClose={() => setOpen(false)} title="기간 선택">
        <View style={s.calHead}>
          <Pressable accessibilityRole="button" accessibilityLabel="이전 달" disabled={offset <= -24} onPress={() => setOffset((v) => v - 1)} hitSlop={8} style={({ pressed }) => [s.calArrow, pressed && s.calPressed, offset <= -24 && { opacity: 0.3 }]}>
            <Ionicons name="chevron-back" size={20} color={c.ink} />
          </Pressable>
          <Text style={s.heading}>{month.getFullYear()}년 {month.getMonth() + 1}월</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="다음 달" disabled={offset >= 0} onPress={() => setOffset((v) => v + 1)} hitSlop={8} style={({ pressed }) => [s.calArrow, pressed && s.calPressed, offset >= 0 && { opacity: 0.3 }]}>
            <Ionicons name="chevron-forward" size={20} color={c.ink} />
          </Pressable>
        </View>
        <View style={s.calGrid}>
          {WEEK.map((w) => <Text key={w} style={s.calWeek}>{w}</Text>)}
          {Array.from({ length: first }, (_, k) => <View key={`b${k}`} style={s.calDay} />)}
          {Array.from({ length: days }, (_, k) => {
            const d = new Date(month.getFullYear(), month.getMonth(), k + 1);
            const future = d > today;
            const edge = draft.start && (d.getTime() === draft.start.getTime() || (draft.end && d.getTime() === draft.end.getTime()));
            const inside = draft.start && draft.end && d > draft.start && d < draft.end;
            const has = logged.has(d.getTime());
            return (
              <Pressable key={k} accessibilityRole="button" accessibilityLabel={`${d.getMonth() + 1}월 ${k + 1}일${has ? ' 기록 있음' : ''}`} accessibilityState={{ selected: !!edge }} disabled={future} onPress={() => pick(d)} style={[s.calDay, inside && s.rangeInside]}>
                <View style={[s.calCell, edge && s.rangeEdge]}>
                  <Text style={[s.calText, future && s.calMuted, edge && s.rangeEdgeText]}>{k + 1}</Text>
                </View>
                {has ? <View style={[s.logDot, edge && { backgroundColor: c.surface }]} /> : null}
              </Pressable>
            );
          })}
        </View>
        <Text style={s.meta}>{hint}</Text>
        <View style={s.sheetButtons}>
          <Button title="초기화" kind="secondary" compact style={s.flex1} onPress={() => setDraft({ start: null, end: null })} />
          <Button title="적용" compact style={s.flex1} onPress={apply} />
        </View>
      </Sheet>
    </Screen>
  );
}

export function AdminReturnLookup({ route, navigation }) {
  const { state, currentUser, policy } = useApp();
  const token = getToken(state, currentUser);
  const [code, setCode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [choices, setChoices] = useState([]);
  const pickup = route.params?.mode === 'pickup';

  useEffect(() => {
    navigation.setOptions({ title: pickup ? '수령 처리' : '반납 처리' });
  }, [navigation, pickup]);

  const open = async (value) => {
    const v = String(value).trim();
    setChoices([]);
    if (!v) {
      Alert.alert(pickup ? '기기 고유 번호나 학번을 입력해 주세요' : '기기 고유 번호를 입력해 주세요');
      return;
    }
    if (token) {
      setLoading(true);
      try {
        let found = null;
        if (pickup) {
          // 학번·기기 번호 둘 다로 찾는다. '없음(404)'만 빈 결과로 보고, 그 밖의 실패는 조회 실패로 알린다
          const isStudentNum = /^\d{6,}$/.test(v);
          const lookup = async (params) => {
            try { return asList(await adminApi.lookupPickups(token, params)); } catch (e) { if (e.status === 404) return []; throw e; }
          };
          let items = await lookup(isStudentNum ? { studentNumber: v } : { unitCode: v });
          if (!items.length) items = await lookup(isStudentNum ? { unitCode: v } : { studentNumber: v });
          // 오늘 받을 예약이 여러 건이면 자동으로 고르지 않고 목록에서 관리자가 고른다
          if (items.length > 1) { setChoices(items); return; }
          found = items[0] || null;
        } else {
          const res = await adminApi.lookupReturns(token, { unitCode: v });
          const items = asList(res);
          found = items[0] || (res?.id ? res : null);
        }
        if (!found) {
          Alert.alert(pickup ? '수령할 예약을 찾을 수 없습니다' : '대여 중 기기를 찾을 수 없습니다', pickup ? '기기 고유 번호나 학번을 확인해 주세요.' : '기기 고유 번호와 현재 보유 상태를 확인해 주세요.');
          return;
        }
        setCode('');
        navigation.navigate('AdminHandoff', pickup ? { bookingId: found.id } : { bookingId: found.id, code: v });
      } catch (e) {
        Alert.alert('조회 실패', e.message || '예약을 찾지 못했습니다.');
      } finally {
        setLoading(false);
      }
      return;
    }
    const b = pickup
      ? state.bookings.find((x) => ['RESERVED', 'WAITING'].includes(x.status) && (x.unitId === v || state.users.find((u) => u.id === x.userId)?.studentNumber === v))
      : state.bookings.find((x) => policy.HELD.includes(x.status) && x.unitId === v);
    if (!b) {
      Alert.alert(pickup ? '수령할 예약을 찾을 수 없습니다' : '대여 중 기기를 찾을 수 없습니다', pickup ? '기기 고유 번호나 학번을 확인해 주세요.' : '기기 고유 번호와 현재 보유 상태를 확인해 주세요.');
      return;
    }
    setCode('');
    navigation.navigate('AdminHandoff', pickup ? { bookingId: b.id } : { bookingId: b.id, code: v });
  };

  return (
    <Screen>
      <Banner text={pickup ? '예약한 학생이 오면 기기를 찍거나 학번으로 찾아 수령 처리합니다.' : '학생이 기기를 들고 오면 찍거나 고유 번호로 찾아 반납 처리합니다.'} />
      <ScanSheet visible={scanning} onClose={() => setScanning(false)} onScanned={(v) => { setScanning(false); open(v); }} title={pickup ? '수령 기기 스캔' : '반납 기기 스캔'} />
      <Section title="QR·바코드로 찾기">
        <Card style={s.scanCard}>
          <View style={s.modeIcon}><Ionicons name="qr-code-outline" size={30} color={c.primary} /></View>
          <Text style={s.modeTitle}>기기에 붙은 코드를 비추세요</Text>
          <Text style={s.modeText}>코드를 읽으면 해당 예약으로 바로 이동합니다.</Text>
        </Card>
        <Button title="카메라 열기" icon="qr-code-outline" disabled={loading} onPress={() => setScanning(true)} />
      </Section>
      {choices.length ? (
        <Section title={`수령할 예약 ${choices.length}건 · 처리할 예약을 고르세요`}>
          <List>
            {choices.map((x, i) => (
              <React.Fragment key={x.id}>
                {i ? <ListLine /> : null}
                <LinkRow title={`${x.student?.name || '탈퇴 회원'} · ${x.modelName || '기자재'}`} subtitle={formatWhen(normalizeBookingForWhen(x), 'start')} onPress={() => { setChoices([]); setCode(''); navigation.navigate('AdminHandoff', { bookingId: x.id }); }} />
              </React.Fragment>
            ))}
          </List>
        </Section>
      ) : null}
      <Section title={pickup ? '고유 번호나 학번으로 찾기' : '고유 번호로 찾기'}>
        <Field label={pickup ? '기기 고유 번호 또는 학번' : '기기 고유 번호'} value={code} onChangeText={setCode} placeholder={pickup ? '기기에 붙은 번호 또는 학번' : '기기에 붙은 고유 번호'} />
        <Button title={loading ? '찾는 중...' : '예약 찾기'} disabled={loading} onPress={() => open(code)} />
      </Section>
    </Screen>
  );
}

export function AdminReturnCorrection({ route, navigation }) {
  const { state, currentUser, run, policy } = useApp();
  const token = getToken(state, currentUser);
  const bookingId = route.params?.bookingId;
  const [serverBooking, setServerBooking] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [date, setDate] = useState(null);
  const [time, setTime] = useState(null);

  useFocusEffect(useCallback(() => {
    if (!token || !bookingId) return;
    let active = true;
    setLoading(true);
    setError('');
    adminApi.getRental(token, bookingId).then((data) => {
      if (active) setServerBooking(data);
    }).catch((e) => {
      if (active) setError(e.message || '기록을 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [token, bookingId]));

  const b = token ? serverBooking : state.bookings.find((x) => x.id === bookingId);
  if (token && loading && !b) return <Screen><Lead>기록을 불러오는 중입니다.</Lead></Screen>;
  if (token && error && !b) return <Screen><Banner tone="danger" text={error} /></Screen>;
  if (!b) return <Screen><Empty title="기록이 없습니다" /></Screen>;

  const model = !token ? state.models.find((m) => m.id === b.modelId) : null;
  const picked = new Date(b.pickedAt || rentalStart(b));
  const today = new Date();
  const range = date
    ? token
      ? {
          open: Math.max((() => { const d = new Date(date); d.setHours(9, 0, 0, 0); return d.getTime(); })(), picked.getTime()),
          close: Math.min((() => { const d = new Date(date); d.setHours(20, 0, 0, 0); return d.getTime(); })(), today.getTime()),
        }
      : {
          open: Math.max(policy.openFor(state, model, date).getTime(), picked.getTime()),
          close: Math.min(policy.closeFor(state, model, date).getTime(), today.getTime()),
        }
    : null;

  const submit = async () => {
    try {
      if (token) {
        await adminApi.correctReturn(token, b.id, { actualReturnedAt: toKst(time) });
        Alert.alert('정정 완료', '실제 반납 시간과 연체 경고가 다시 계산되었습니다.', [{ text: '확인', onPress: () => navigation.goBack() }]);
        return;
      }
      const next = policy.correctReturn(state, b.id, currentUser.id, new Date(time));
      run(() => next);
      Alert.alert('정정 완료', '실제 반납 시간과 연체 경고가 다시 계산되었습니다.');
      navigation.goBack();
    } catch (e) {
      Alert.alert('정정할 수 없습니다', e.message);
    }
  };

  return (
    <Screen>
      <Banner text="실제 반납 시각을 고르세요. 연체 경고를 다시 계산하고 관리 기록에 남깁니다." />
      <Text style={s.meta}>기록된 반납: {formatDate(b.returnedAt)}</Text>
      <DateField label="실제 반납 날짜" value={date} onChange={(d) => { setDate(d); setTime(null); }} min={picked} max={today} blocked={(d) => (token ? [0, 6].includes(d.getDay()) : policy.closedDay(state, d))} />
      {date && !(range && range.open <= range.close) ? (
        <Text style={s.meta}>이 날은 고를 수 있는 시간이 없습니다.</Text>
      ) : (
        <ClockField label="실제 반납 시각" value={time} onChange={setTime} min={range?.open} max={range?.close} disabled={!date} placeholder={date ? '운영 시간 안에서 5분 단위' : '날짜를 먼저 고르세요'} />
      )}
      <Button title="정정 저장" disabled={!time} onPress={submit} />
    </Screen>
  );
}

const s = StyleSheet.create({
  calHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  calArrow: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  calPressed: { backgroundColor: c.softPress },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calWeek: { width: '14.285%', textAlign: 'center', fontSize: 12, fontWeight: '700', color: c.muted, paddingVertical: 4 },
  calDay: { width: '14.285%', height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  calCell: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent' },
  calHoliday: {},
  calToday: { backgroundColor: c.soft, borderRadius: 10 },
  calTodayText: { color: c.primary, fontWeight: '800' },
  calTodaySwatch: { width: 16, height: 16, borderRadius: 5, backgroundColor: c.soft },
  calText: { fontSize: 14, color: c.ink },
  calMuted: { color: '#CBD5E1' },
  calHolidayText: { color: c.danger, fontWeight: '800' },
  calLegend: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  calDot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2 },
  calLegendHoliday: { fontSize: 13, fontWeight: '800', color: c.danger },
  pills: { flexDirection: 'row', gap: 6, flexShrink: 0 },
  rangeField: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
  rangeText: { flex: 1, fontSize: 16, fontWeight: '600', color: c.ink },
  rangeEmpty: { color: c.muted, fontWeight: '400' },
  rangeClear: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  groupTitle: { fontSize: 15, fontWeight: '700', color: c.muted },
  rangeInside: { backgroundColor: c.soft },
  rangeEdge: { backgroundColor: c.primary },
  rangeEdgeText: { color: c.surface, fontWeight: '800' },
  logDot: { position: 'absolute', bottom: 3, width: 4, height: 4, borderRadius: 2, backgroundColor: c.primary },
  sheetButtons: { flexDirection: 'row', gap: 8 },
  flex1: { flex: 1 },
  calLegendClosed: { fontSize: 13, color: '#CBD5E1', marginLeft: 4 },
  actionRow: { flexDirection: 'row', gap: 12 },
  action: { flex: 1, minHeight: 128, borderRadius: 16, backgroundColor: c.primary, padding: 16, justifyContent: 'space-between', gap: 12 },
  actionPressed: { backgroundColor: c.primaryPress },
  actionIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  actionBody: { gap: 4 },
  actionTitle: { fontSize: 17, fontWeight: '800', color: '#fff' },
  actionText: { fontSize: 12, lineHeight: 17, color: 'rgba(255,255,255,0.85)' },
  statusCard: { flexDirection: 'row', backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.border, overflow: 'hidden' },
  statusCell: { flex: 1, paddingVertical: 12, paddingHorizontal: 4, alignItems: 'center', gap: 2 },
  statusLine: { borderLeftWidth: 1, borderLeftColor: c.border },
  statusPressed: { backgroundColor: c.surfacePress },
  statusNumber: { fontSize: 20, fontWeight: '800', color: c.primary },
  statusZero: { color: c.muted },
  statusLabel: { fontSize: 12, color: c.muted, textAlign: 'center' },
  selectWrap: { borderWidth: 1, borderColor: c.border, borderRadius: 12, backgroundColor: c.surface, overflow: 'hidden' },
  selectBox: { minHeight: 52, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  selectValue: { fontSize: 15, fontWeight: '700', color: c.ink, flexShrink: 1 },
  selectHint: { fontSize: 15, color: '#94A3B8' },
  selectList: { borderTopWidth: 1, borderTopColor: c.border, maxHeight: 264 },
  selectRow: { minHeight: 48, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: c.border },
  selectOn: { backgroundColor: c.soft },
  modeRow: { flexDirection: 'row', gap: 12 },
  mode: { flex: 1, alignItems: 'center', paddingVertical: 20, gap: 8 },
  modeIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' },
  modeTitle: { fontSize: 15, fontWeight: '700', color: c.ink, textAlign: 'center' },
  modeText: { fontSize: 12, lineHeight: 18, color: c.muted, textAlign: 'center' },
  scanCard: { alignItems: 'center', paddingVertical: 24, gap: 8 },
  pickWrap: { position: 'relative', zIndex: 20 },
  pickDrop: { position: 'absolute', top: 84, left: 0, right: 0, maxHeight: 264, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: 12, overflow: 'hidden', shadowColor: c.shadow, shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: Platform.OS === 'android' ? 0 : 4 },
  pickRow: { minHeight: 52, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: c.border },
  pickRowPressed: { backgroundColor: c.softPress },
  pickName: { fontSize: 14, fontWeight: '700', color: c.ink },
  pickMeta: { fontSize: 12, color: c.muted, marginTop: 2 },
  modelList: { gap: 8 },
  modelRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  modelImage: { width: 56, height: 56 },
  imageRow: { gap: 8, paddingVertical: 4 },
  editImage: { width: 96, height: 96, borderRadius: 12 },
  modelText: { flex: 1 },
  modelCategory: { fontSize: 12, color: c.primary, fontWeight: '700' },
  modelName: { fontSize: 15, color: c.ink, fontWeight: '700', marginTop: 4 },
  modelMeta: { fontSize: 12, color: c.muted, marginTop: 4 },
  idCard: { padding: 12 },
  idImage: { width: '100%', aspectRatio: 900 / 560, borderRadius: 12, overflow: 'hidden' },
  idFill: { width: '100%', height: '100%' },
  hyCrop: { position: 'absolute', top: 0, bottom: 0, overflow: 'hidden', backgroundColor: '#F4F7FD' },
  hyBlue: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: '#1556BD' },
  hyHandle: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.5)' },
  hyName: { position: 'absolute', left: 0, right: 0, textAlign: 'center', color: '#fff', fontWeight: '700' },
  hyMeta: { position: 'absolute', left: 0, right: 0, textAlign: 'center', color: '#fff' },
  hyFace: { position: 'absolute', overflow: 'hidden', backgroundColor: '#D3D9E3', borderColor: '#fff' },
  hyFacePart: { position: 'absolute', backgroundColor: '#A7B0BE' },
  metrics: { flexDirection: 'row', gap: 8 },
  metric: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  metricNumber: { fontSize: 23, fontWeight: '800', color: c.primary },
  metricLabel: { fontSize: 12, color: c.muted, marginTop: 4 },
  heading: { fontSize: 15, fontWeight: '700', color: c.ink, flexShrink: 1 },
  meta: { fontSize: 12, color: c.muted, lineHeight: 18 },
  body: { fontSize: 13, color: c.ink, lineHeight: 20, marginVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  half: { flex: 1 },
  third: { flex: 1 },
  card: { padding: 12, gap: 4 },
  rowList: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 38 },
  statLabel: { width: 94, fontSize: 12, color: c.ink },
  statTrack: { flex: 1, height: 9, borderRadius: 5, backgroundColor: c.soft },
  statBar: { height: 9, backgroundColor: c.primary, borderRadius: 5 },
  statNumber: { width: 30, textAlign: 'right', fontWeight: '700', color: c.ink },
  // 운영 요약은 막대가 없으므로 칸 이름이 남는 너비를 다 쓰고 숫자는 위 막대 표처럼 오른쪽 끝에 붙는다
  summaryLabel: { flex: 1, fontSize: 12, color: c.ink },
});
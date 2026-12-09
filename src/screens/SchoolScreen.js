import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button, Screen, SelectField, Text } from '../design/components';
import { colors as c } from '../design/tokens';
import { SCHOOLS, findSchool } from '../data/schools';
import { useApp } from '../state/AppProvider';

// 학교 로고. 로고 파일이 없는 학교와 아직 고르지 않은 상태는 연한 원 안의 학교 아이콘으로 그린다
export function SchoolLogo({ school, size = 120 }) {
  if (school?.logo) return <Image source={school.logo} resizeMode="contain" accessibilityLabel={`${school.name} 로고`} style={{ width: size, height: size }} />;
  return <View style={[s.emptyLogo, { width: size, height: size, borderRadius: size / 2 }]}><Ionicons name="school-outline" size={Math.round(size * 0.44)} color={c.primary} /></View>;
}

// 로그인 화면 위쪽: 고른 학교와 "학교 바꾸기"
export function SchoolBadge({ school, onChange }) {
  return <View style={s.badge}>
    <SchoolLogo school={school} size={40} />
    <Text style={s.badgeName} numberOfLines={1}>{school?.name || '학교를 선택해 주세요'}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="학교 바꾸기" onPress={onChange} hitSlop={8} style={({ pressed }) => [s.change, pressed && { opacity: 0.6 }]}><Text style={s.changeText}>학교 바꾸기</Text></Pressable>
  </View>;
}

const OPTIONS = SCHOOLS.map(school => ({ value: school.id, label: school.name, disabled: !school.available, tag: school.available ? undefined : '준비 중' }));

// 앱 첫 화면(고른 학교가 없을 때)이자 로그인 화면의 "학교 바꾸기"로 들어오는 화면
export function SchoolSelectScreen({ navigation, route }) {
  const { school, selectSchool } = useApp();
  const changing = route?.name === 'SchoolChange';
  const [pickedId, setPickedId] = useState(changing ? school?.id || null : null);
  const [busy, setBusy] = useState(false);
  const picked = findSchool(pickedId);
  const next = async () => {
    if (!picked || busy) return;
    setBusy(true);
    const saved = await selectSchool(picked.id);
    // 처음 고를 때는 저장되는 순간 이 화면이 빠지고 로그인 화면이 뜬다. 바꾸러 들어온 경우만 직접 돌아간다
    if (changing) { setBusy(false); if (saved && navigation.canGoBack()) navigation.goBack(); }
  };
  return <Screen scroll={false}>
    <View style={s.hero}>
      <SchoolLogo school={picked} />
      <Text style={[s.name, !picked && s.nameEmpty]}>{picked ? picked.name : '학교를 선택해 주세요'}</Text>
    </View>
    <SelectField label="학교" value={pickedId} options={OPTIONS} onChange={setPickedId} placeholder="학교를 선택하세요" />
    <Text style={s.note}>다른 학교는 순서대로 열릴 예정이에요</Text>
    <View style={s.fill} />
    <Button title="다음" disabled={!picked || busy} onPress={next} />
  </Screen>;
}

const s = StyleSheet.create({
  emptyLogo: { backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' },
  hero: { alignItems: 'center', gap: 16, paddingTop: 40, paddingBottom: 16 },
  name: { fontSize: 22, fontWeight: '700', color: c.ink, letterSpacing: -0.4, textAlign: 'center' },
  nameEmpty: { color: c.muted },
  note: { fontSize: 13, color: c.muted, lineHeight: 20 },
  fill: { flex: 1 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  badgeName: { flex: 1, fontSize: 17, fontWeight: '700', color: c.ink },
  change: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  changeText: { fontSize: 14, fontWeight: '600', color: c.primary },
});

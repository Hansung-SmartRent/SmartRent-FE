import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Easing, Image, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, EquipmentImage, PhotoSheet, ScanSheet, Screen, Section, Sheet, Title, Text, useToast } from '../design/components';
import { colors as c } from '../design/tokens';
import { FONT } from '../design/fonts';
import { useApp } from '../state/AppProvider';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getToken, rentalApi } from '../api/rentalApi';

export default function ScanScreen({ navigation, route }) {
  const { state, currentUser } = useApp();
  const token = getToken(state, currentUser);
  const server = !!token;
  const [query, setQuery] = useState('');
  const [serverMatches, setServerMatches] = useState([]);
  const [searchError, setSearchError] = useState('');
  const [searching, setSearching] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [camera, setCamera] = useState(false);
  const insets = useSafeAreaInsets();
  const { toast, show } = useToast({ top: insets.top + 12 }); // 탭 화면은 머리 막대가 없어서 상태 표시줄 아래에 띄운다
  useEffect(() => { if (route?.params?.scan) setScanning(true); }, [route?.params?.scan]);
  const openPhoto = image => {
    if (!image?.uri) return;
    if (server || photoMatches(state.models, image.uri).length) {
      navigation.navigate('PhotoResult', { uri: image.uri, mimeType: image.mimeType, fileName: image.fileName, file: image.file });
    } else {
      show('사진과 맞는 기자재를 찾지 못했습니다. 기자재가 화면 가운데에 크게 나오도록 다시 찍어 주세요.');
    }
  };
  const shoot = async from => {
    setPhotoSheet(false);
    await new Promise(r => setTimeout(r, 350));
    try {
      if (from === 'camera' && Platform.OS === 'web') {
        Alert.alert('카메라를 열 수 없습니다', '카메라는 휴대폰 앱에서 사용할 수 있습니다. 웹에서는 갤러리에서 사진을 선택해 주세요.');
        return;
      }
      if (from === 'camera') { setCamera(true); return; }
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
      if (!res.canceled) openPhoto(res.assets?.[0]);
    } catch (e) {
      Alert.alert(from === 'camera' ? '카메라를 열 수 없습니다' : '사진을 불러올 수 없습니다', from === 'camera' ? '이 기기에서는 카메라를 쓸 수 없습니다. 앨범에서 골라 주세요.' : String(e?.message || e));
    }
  };
  useEffect(() => {
    if (!server || !query.trim()) { setServerMatches([]); setSearchError(''); setSearching(false); return; }
    let active = true; const timer = setTimeout(() => { setSearching(true); rentalApi.getModels(token, { q: query.trim() }).then(data => { if (active) { setServerMatches(Array.isArray(data) ? data : data?.items || []); setSearchError(''); setSearching(false); } }).catch(error => { if (active) { setServerMatches([]); setSearchError(error.message); setSearching(false); } }); }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [server, token, query]);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    if (server) return serverMatches;
    const usable = state.models.filter(m => !m.archived);
    const byName = usable.filter(m => m.name.toLowerCase().includes(q));
    const byCategory = usable.filter(m => !byName.includes(m) && m.category.toLowerCase().includes(q));
    return [...byName, ...byCategory];
  }, [state.models, query, server, serverMatches]);
  const open = model => { setQuery(''); navigation.navigate('Detail', { modelId: model.id }); };
  const fromCode = async value => {
    if (server) { setScanning(false); try { const result = await rentalApi.getUnitByCode(token, String(value).trim()); if (result?.model?.id != null) navigation.navigate('Detail', { modelId: result.model.id }); else Alert.alert('기자재를 찾을 수 없습니다'); } catch (error) { Alert.alert('기자재를 찾을 수 없습니다', error.message); } return; }
    const v = String(value).trim().toLowerCase();
    const model = state.models.find(m => !m.archived && m.units.some(u => u.id.toLowerCase() === v)) || state.models.find(m => !m.archived && (m.id.toLowerCase() === v || m.name.toLowerCase() === v));
    setScanning(false);
    if (model) open(model); else Alert.alert('기자재를 찾을 수 없습니다', '읽은 코드와 일치하는 기자재가 없습니다.');
  };
  return <View style={s.fill}><Screen scroll={false}>
    <Title subtitle="기자재를 찍거나 이름으로 찾아 어떤 기자재인지 확인하세요.">기자재 스캔</Title>
    <PhotoSheet visible={camera} onClose={() => setCamera(false)} onTaken={image => { setCamera(false); setTimeout(() => openPhoto(image), 350); }} />
    <ScanSheet visible={scanning} onClose={() => setScanning(false)} onScanned={fromCode} title="기자재 스캔" />
    <Sheet visible={photoSheet} onClose={() => setPhotoSheet(false)} title="사진으로 찾기"><Text>사진은 비슷한 기자재를 찾는 데만 쓰고 저장하지 않아요. 사람 얼굴이 나오지 않게 찍어 주세요.</Text><Button title="카메라로 찍기" icon="camera-outline" kind="secondary" onPress={() => shoot('camera')} /><Button title="앨범에서 고르기" icon="images-outline" kind="secondary" onPress={() => shoot('library')} /></Sheet>
    <Card style={s.ask} accessibilityLabel="AI에게 묻기" onPress={() => navigation.navigate('Assistant')}>
      <View style={s.modeIcon}><Ionicons name="sparkles-outline" size={26} color={c.primary} /></View>
      <View style={s.askText}>
        <Text style={s.askTitle}>AI에게 묻기</Text>
        <Text style={s.askBody}>하려는 일을 말하면 맞는 기자재를 찾아 드려요</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={c.muted} />
    </Card>
    <Section title="찍어서 찾기">
      <View style={s.modeRow}>
        <Card style={s.mode} accessibilityLabel="사진으로 찾기" onPress={() => setPhotoSheet(true)}>
          <View style={s.modeIcon}><Ionicons name="camera-outline" size={26} color={c.primary} /></View>
          <Text style={s.modeTitle}>사진으로 찾기</Text>
          <Text style={s.modeText}>등록된 기자재 중 찍은 사진과 가장 유사한 항목들을 보여줍니다</Text>
        </Card>
        <Card style={s.mode} accessibilityLabel="QR·바코드로 찾기" onPress={() => setScanning(true)}>
          <View style={s.modeIcon}><Ionicons name="qr-code-outline" size={26} color={c.primary} /></View>
          <Text style={s.modeTitle}>QR·바코드로 찾기</Text>
          <Text style={s.modeText}>기기에 붙은 QR이나 바코드를 비춰 주세요.</Text>
        </Card>
      </View>
    </Section>
    <Section title="이름으로 찾기">
      <View style={s.searchWrap}>
        <View style={s.searchBox}>
          <Ionicons name="search-outline" size={18} color={c.muted} />
          <TextInput accessibilityLabel="기자재 이름 검색" placeholder="기자재 이름이나 분류" placeholderTextColor="#94A3B8" value={query} onChangeText={setQuery} autoCorrect={false} style={s.searchInput} />
          {query ? <Pressable accessibilityRole="button" accessibilityLabel="검색어 지우기" onPress={() => setQuery('')} hitSlop={8}><Ionicons name="close-circle" size={18} color={c.muted} /></Pressable> : null}
        </View>
        {query.trim() ? <View style={s.dropdown}>
          {matches.length
            ? <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled style={s.dropdownScroll}>
                {matches.map(m => <Pressable key={m.id} accessibilityRole="button" accessibilityLabel={`${m.name} 상세 보기`} onPress={() => open(m)} android_ripple={{ color: c.softPress }} style={({ pressed }) => [s.row, pressed && s.rowPressed]}>
                  <EquipmentImage model={m} uri={server ? m.thumbnailUrl : undefined} style={s.rowImage} />
                  <View style={s.rowText}>
                    {m.category ? <Text style={s.rowCategory}>{m.category}</Text> : null}
                    <Text style={s.rowName} numberOfLines={1}>{m.name}</Text>
                    {m.manufacturer ? <Text style={s.rowMeta} numberOfLines={1}>{m.manufacturer}</Text> : null}
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={c.muted} />
                </Pressable>)}
              </ScrollView>
            : <View style={s.none}><Text style={s.noneText}>{searchError || (searching ? "검색 중입니다" : "일치하는 기자재가 없습니다")}</Text></View>}
        </View> : null}
      </View>
    </Section>
  </Screen>{toast}</View>;
}
// 사진으로 찾기(시연용): 사진마다 정해진 값으로 비슷한 기자재를 고른다. 실제 서비스에서는 서버의 이미지 분석 결과가 들어온다.
// 알아보지 못했거나 맞는 기자재가 없으면 빈 목록을 돌려준다(시연에서는 사진 네 장 중 한 장꼴).
function photoMatches(models, uri) {
  const pool = models.filter(m => !m.archived && m.imageId);
  let h = 0; for (const ch of String(uri || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  if (!uri || h % 4 === 0) return [];
  const out = []; const cats = new Set();
  for (let k = 0; out.length < 3 && k < pool.length * 2; k++) { const m = pool[(h + k * 7) % pool.length]; if (!out.includes(m) && (!cats.has(m.category) || k >= pool.length)) { out.push(m); cats.add(m.category); } }
  return out;
}
export function PhotoResultScreen({ navigation, route }) {
  const { state, currentUser } = useApp();
  const token = getToken(state, currentUser);
  const uri = route?.params?.uri;
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(!!token);
  const [error, setError] = useState('');
  // 분석하는 동안 초록 게이지가 천천히 90%까지 차고, 서버 답이 오면 끝까지 채운 뒤 결과를 보여 준다
  const gauge = useRef(new Animated.Value(0)).current;
  const [gaugeDone, setGaugeDone] = useState(!token);
  useEffect(() => {
    if (!token) return;
    if (loading) { gauge.setValue(0); setGaugeDone(false); Animated.timing(gauge, { toValue: 0.9, duration: 8000, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start(); return; }
    gauge.stopAnimation();
    Animated.timing(gauge, { toValue: 1, duration: 300, easing: Easing.out(Easing.quad), useNativeDriver: false }).start(() => setGaugeDone(true));
  }, [loading, token, gauge]);
  const judging = loading || !gaugeDone;
  useEffect(() => {
    if (!token || !uri) return;
    let active = true; setLoading(true); setError('');
    rentalApi.recognizePhoto(token, { uri, mimeType: route?.params?.mimeType, fileName: route?.params?.fileName, file: route?.params?.file }).then(data => { if (active) { setResult((data?.items || []).slice(0, 5)); setLoading(false); } }).catch(e => { if (active) { setError(e.code === 'NOT_FOUND' ? '사진과 비슷한 기자재를 찾지 못했어요' : e.code === 'FILE_INVALID' ? 'jpg 또는 png 사진을 골라 주세요(10MB 이하)' : e.code === 'AI_UNAVAILABLE' ? '잠시 뒤 다시 시도해 주세요' : e.message); setLoading(false); } });
    return () => { active = false; };
  }, [token, uri, route?.params?.mimeType, route?.params?.fileName]);
  const demoPicks = useMemo(() => token ? [] : photoMatches(state.models, uri), [state.models, uri, token]);
  const picks = token ? (result || []) : demoPicks;
  return <Screen>
    {uri ? <Image source={{ uri }} style={s.shot} resizeMode="cover" accessibilityLabel="찍은 사진" /> : null}
    <Section title="비슷한 기자재">
      {judging ? <View accessibilityRole="progressbar" accessibilityLabel="사진을 분석하고 있어요"><Text style={s.gaugeText}>사진을 분석하고 있어요</Text><View style={s.gaugeTrack}><Animated.View style={[s.gaugeFill, { width: gauge.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} /></View></View> : error ? <Text>{error}</Text> : !picks.length ? <Text>사진과 비슷한 기자재를 찾지 못했어요</Text> : null}
      {!judging && picks.length ? <Card style={s.resultCard}>{picks.map((m, i) => <Pressable key={m.id} accessibilityRole="button" accessibilityLabel={`${m.name} 상세 보기`} onPress={() => navigation.navigate('Detail', { modelId: m.id })} android_ripple={{ color: c.softPress }} style={({ pressed }) => [s.row, i === picks.length - 1 && s.rowLast, pressed && s.rowPressed]}>
        <EquipmentImage model={m} uri={token ? m.thumbnailUrl : undefined} style={s.resultImage} />
        <View style={s.rowText}>{m.category ? <Text style={s.rowCategory}>{m.category}</Text> : null}<Text style={s.rowName} numberOfLines={2}>{m.name}</Text>{m.manufacturer ? <Text style={s.rowMeta} numberOfLines={1}>{m.manufacturer}</Text> : null}</View>
        <Ionicons name="chevron-forward" size={18} color={c.muted} />
      </Pressable>)}</Card> : null}
    </Section>
    <View style={s.fallback}><Text style={s.fallbackText}>찾는 기자재가 없나요?</Text><Button title="QR·바코드로 찾기" icon="qr-code-outline" kind="secondary" onPress={() => navigation.navigate('Main', { screen: 'Scan', params: { scan: Date.now() } })} /></View>
  </Screen>;
}
const s = StyleSheet.create({ fill: { flex: 1 },
  shot: { width: '100%', aspectRatio: 4 / 3, borderRadius: 16, backgroundColor: c.surfacePress }, gaugeText: { fontSize: 14, color: c.muted, marginBottom: 10 }, gaugeTrack: { height: 10, borderRadius: 5, backgroundColor: c.successSoft, overflow: 'hidden' }, gaugeFill: { height: 10, borderRadius: 5, backgroundColor: '#22C55E' },
  resultCard: { padding: 0, overflow: 'hidden' },
  rowLast: { borderBottomWidth: 0 },
  resultImage: { width: 56, height: 56 },
  fallback: { gap: 8 },
  fallbackText: { fontSize: 14, color: c.muted, textAlign: 'center' },
  ask: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  askText: { flex: 1, gap: 4 },
  askTitle: { fontSize: 15, fontWeight: '700', color: c.ink },
  askBody: { fontSize: 12, lineHeight: 18, color: c.muted },
  modeRow: { flexDirection: 'row', gap: 12 },
  mode: { flex: 1, alignItems: 'center', paddingVertical: 20, gap: 8 },
  modeIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' },
  modeTitle: { fontSize: 15, fontWeight: '700', color: c.ink, textAlign: 'center' },
  modeText: { fontSize: 12, lineHeight: 18, color: c.muted, textAlign: 'center' },
  searchWrap: { position: 'relative', zIndex: 10 },
  searchBox: { height: 52, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: 12, paddingHorizontal: 16 },
  searchInput: { fontFamily: FONT.regular, flex: 1, fontSize: 15, color: c.ink },
  dropdown: { position: 'absolute', top: 60, left: 0, right: 0, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: 12, overflow: 'hidden', shadowColor: c.shadow, shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: Platform.OS === 'android' ? 0 : 4 },
  dropdownScroll: { maxHeight: 340 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border },
  rowPressed: { backgroundColor: c.softPress },
  rowImage: { width: 48, height: 48 },
  rowText: { flex: 1 },
  rowCategory: { fontSize: 12, fontWeight: '700', color: c.primary },
  rowName: { fontSize: 14, fontWeight: '700', color: c.ink, marginTop: 2 },
  rowMeta: { fontSize: 12, color: c.muted, marginTop: 2 },
  none: { paddingVertical: 20, alignItems: 'center' },
  noneText: { fontSize: 13, color: c.muted },
});

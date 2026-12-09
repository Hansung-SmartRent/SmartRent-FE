import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { FONT } from './fonts';

// 네이티브 시작 화면(app.json의 expo-splash-screen)과 똑같이 생긴 화면을 JS로 그려 바꿔치기가 보이지 않게 한다.
// 네이티브: 파란 바탕 + splash-icon.png를 화면 정가운데 200×200으로(아이폰 storyboard 200pt, 안드로이드 12+도 실제 화면에서 200dp로 재서 맞춤)
export const LAUNCH_BG = '#3042BC';
const ICON = require('../../assets/images/splash-icon.png');
const ICON_SIZE = 200;
// 그림 안 실제 말풍선은 아래쪽 28dp가 투명 여백이라, 가운데에서 72dp 아래가 보이는 끝이다. 글자는 그 아래 조금 띄워 둔다
const TEXT_TOP = 84;
const WORD = 'SmartRent';
const STAGGER = 50, LETTER_MS = 300, HOLD_MS = 120, FADE_MS = 250;

// ready: 로그인 정보 복원이 끝났는지. 글자가 다 나오고 ready가 되면 페이드아웃한 뒤 사라진다
export default function LaunchOverlay({ ready }) {
  const letters = useRef(WORD.split('').map(() => new Animated.Value(0))).current;
  const fade = useRef(new Animated.Value(1)).current;
  const [laidOut, setLaidOut] = useState(false);
  const [iconLoaded, setIconLoaded] = useState(false);
  const [shown, setShown] = useState(false);
  const [lettersDone, setLettersDone] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);

  // 이 화면이 그려지고 그림까지 올라온 뒤에 네이티브 시작 화면을 닫는다(그림이 늦으면 0.5초 뒤 그냥 닫는다)
  useEffect(() => {
    if (shown) return undefined;
    const show = () => { setShown(true); SplashScreen.hideAsync().catch(() => {}); };
    if (laidOut && iconLoaded) { const id = requestAnimationFrame(show); return () => cancelAnimationFrame(id); }
    const t = setTimeout(show, 500);
    return () => clearTimeout(t);
  }, [laidOut, iconLoaded, shown]);

  // 한 글자씩 아래에서 살짝 올라오며 나타난다
  useEffect(() => {
    if (!shown) return;
    Animated.stagger(STAGGER, letters.map(v => Animated.timing(v, { toValue: 1, duration: LETTER_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true })))
      .start(() => setLettersDone(true));
  }, [shown, letters]);

  useEffect(() => {
    if (!lettersDone || !ready) return undefined;
    const t = setTimeout(() => {
      setLeaving(true);
      Animated.timing(fade, { toValue: 0, duration: FADE_MS, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => setGone(true));
    }, HOLD_MS);
    return () => clearTimeout(t);
  }, [lettersDone, ready, fade]);

  if (gone) return null;
  return <Animated.View pointerEvents={leaving ? 'none' : 'auto'} style={[s.root, { opacity: fade }]} onLayout={() => setLaidOut(true)}>
    {/* 파란 화면 동안은 흰 상태 표시줄, 사라지기 시작하면 앱과 같은 검은 글자로 되돌린다(내려가며 원래 값으로 안 돌아오는 경우가 있어 직접 맞춘다) */}
    <StatusBar style={leaving ? 'dark' : 'light'} />
    <View style={s.center} pointerEvents="none">
      <Image source={ICON} style={s.icon} resizeMode="contain" fadeDuration={0} onLoad={() => setIconLoaded(true)} onError={() => setIconLoaded(true)} />
    </View>
    <View style={s.word} pointerEvents="none" accessible accessibilityLabel={WORD}>
      {WORD.split('').map((ch, i) => <Animated.Text key={i} allowFontScaling={false} style={[s.letter, { opacity: letters[i], transform: [{ translateY: letters[i].interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }]}>{ch}</Animated.Text>)}
    </View>
  </Animated.View>;
}

// RN 0.86에는 StyleSheet.absoluteFillObject가 없어(펼치면 빈 값) 화면 전체 덮기를 직접 적는다
const FILL = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };
const s = StyleSheet.create({
  root: { ...FILL, backgroundColor: LAUNCH_BG, zIndex: 9999, elevation: 9999 },
  center: { ...FILL, alignItems: 'center', justifyContent: 'center' },
  icon: { width: ICON_SIZE, height: ICON_SIZE },
  word: { position: 'absolute', left: 0, right: 0, top: '50%', marginTop: TEXT_TOP, flexDirection: 'row', justifyContent: 'center' },
  letter: { color: '#FFFFFF', fontFamily: FONT.bold, fontWeight: 'normal', fontSize: 30, lineHeight: 40, includeFontPadding: false },
});

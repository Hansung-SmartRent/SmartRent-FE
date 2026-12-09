// 앱 안내창: Alert.alert를 휴대폰(안드로이드·아이폰)과 웹 모두 앱 디자인 창 하나로 그린다.
// 기기 기본 창(안드로이드 회색 창, iOS 창)은 쓰지 않는다. 앱 어디서 Alert.alert를 불러도 이 창이 뜬다.
// 버튼 규칙: 2개면 가로로 놓고 취소를 왼쪽에, 3개 이상이면 세로로 쌓고 취소를 맨 아래에 둔다.
// 취소(style 'cancel')는 연보라, 위험한 동작(style 'destructive')은 주황, 나머지는 보라 버튼이다.
import React from 'react';
import { Alert, Animated, Easing, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './components';
import { colors as c } from './tokens';
import { FONT } from './fonts';

const queue = []; const listeners = new Set();
const emit = () => listeners.forEach(fn => fn([...queue]));
Alert.alert = (title, message, buttons, options) => { queue.push({ title, message, buttons: buttons && buttons.length ? buttons : [{ text: '확인' }], options: options || {} }); emit(); };
Alert.alert.__korean = true;

export function AlertHost() {
  const [items, setItems] = React.useState([]);
  const a = React.useRef(new Animated.Value(0)).current;
  const busy = React.useRef(false);
  React.useEffect(() => { listeners.add(setItems); setItems([...queue]); return () => { listeners.delete(setItems); }; }, []);
  const current = items[0];
  const native = Platform.OS !== 'web';
  React.useEffect(() => { if (current) { busy.current = false; a.setValue(0); Animated.timing(a, { toValue: 1, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start(); } }, [current]);
  if (!current) return null;
  const list = current.buttons;
  const cancel = list.find(b => b.style === 'cancel');
  const ordered = list.length === 2 ? (cancel ? [cancel, ...list.filter(b => b !== cancel)] : list) : (cancel ? [...list.filter(b => b !== cancel), cancel] : list);
  const row = ordered.length <= 2;
  const close = b => {
    if (busy.current) return; busy.current = true;
    Animated.timing(a, { toValue: 0, duration: 130, easing: Easing.in(Easing.cubic), useNativeDriver: native }).start(() => { queue.shift(); emit(); b?.onPress?.(); if (!b) current.options.onDismiss?.(); });
  };
  // 안드로이드 뒤로 가기: 취소 버튼이 있으면 취소, 버튼이 하나면 그 버튼, 바깥 눌러 닫기를 허용한 창이면 그냥 닫는다
  const back = () => { if (cancel) close(cancel); else if (list.length === 1) close(list[0]); else if (current.options.cancelable) close(null); };
  const box = <Animated.View style={[st.back, { opacity: a }]}>
    <Pressable style={StyleSheet.absoluteFill} accessible={false} onPress={() => { if (current.options.cancelable) close(cancel || null); }} />
    <Animated.View accessibilityViewIsModal style={[st.box, { transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] }]}>
      {current.title ? <Text style={st.title} accessibilityRole="header">{current.title}</Text> : null}
      {current.message ? <Text style={st.message}>{current.message}</Text> : null}
      <View style={[st.buttons, row ? st.row : st.column]}>{ordered.map((b, i) => {
        const kind = b.style === 'cancel' ? 'cancel' : b.style === 'destructive' ? 'danger' : 'primary';
        return <Pressable key={i} accessibilityRole="button" accessibilityLabel={b.text} onPress={() => close(b)}
          android_ripple={{ color: kind === 'cancel' ? c.softPress : 'rgba(255,255,255,0.24)', foreground: true }}
          style={({ pressed }) => [st.button, row && st.rowButton, st[kind], pressed && st[kind + 'Pressed']]}>
          <Text style={[st.buttonText, kind === 'cancel' && st.cancelText]} numberOfLines={2}>{b.text}</Text>
        </Pressable>;
      })}</View>
    </Animated.View>
  </Animated.View>;
  if (!native) return box;
  return <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={back}>{box}</Modal>;
}

const st = StyleSheet.create({
  back: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, zIndex: 2500 },
  box: { width: '100%', maxWidth: 340, borderRadius: 20, backgroundColor: c.surface, paddingTop: 24, paddingHorizontal: 20, paddingBottom: 20, shadowColor: c.shadow, shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 12 },
  title: { fontSize: 18, lineHeight: 26, fontFamily: FONT.bold, color: c.ink, textAlign: 'center' },
  message: { marginTop: 8, fontSize: 15, lineHeight: 22, fontFamily: FONT.regular, color: c.muted, textAlign: 'center' },
  buttons: { marginTop: 20, gap: 8 },
  row: { flexDirection: 'row' },
  column: { flexDirection: 'column' },
  button: { minHeight: 48, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  rowButton: { flex: 1 },
  primary: { backgroundColor: c.primary }, primaryPressed: { backgroundColor: c.primaryPress },
  danger: { backgroundColor: c.dangerButton }, dangerPressed: { backgroundColor: c.dangerButtonPress },
  cancel: { backgroundColor: c.soft }, cancelPressed: { backgroundColor: c.softPress },
  buttonText: { fontSize: 15, lineHeight: 21, fontFamily: FONT.bold, color: '#fff', textAlign: 'center' },
  cancelText: { color: c.primary },
});

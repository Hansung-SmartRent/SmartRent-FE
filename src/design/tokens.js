import { Platform } from 'react-native';

export const colors = {
  // 안드로이드는 그림자 투명도를 무시하고 색을 진하게 그려서 보라 그림자가 번쩍여 보인다. 안드로이드만 짙은 남색 그림자로 쓴다
  shadow: Platform.OS === 'android' ? '#0F172A' : '#4F46E5',
  bg: '#F8FAFC', surface: '#FFFFFF', ink: '#0F172A', muted: '#64748B', primary: '#4F46E5', violet: '#7C3AED', border: '#E2E8F0',
  soft: '#EEF2FF', softPress: '#E0E7FF', primaryPress: '#4338CA', dangerPress: '#991B1B', surfacePress: '#F1F5F9', tintPress: 'rgba(79,70,229,0.12)', success: '#047857', successSoft: '#ECFDF5', warning: '#B45309', warningSoft: '#FFFBEB', danger: '#B91C1C', dangerSoft: '#FEF2F2', dark: '#111827', badge: '#FF3B30', holiday: '#D05925', orange: '#C2410C', rentingDot: '#9BD94A', dangerButton: '#ED682C', dangerButtonPress: '#D4571F', dueDot: '#E88331', orangeSoft: '#FFF1E6',
};
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, section: 32 };
export const radius = { input: 12, card: 16, pill: 999 };

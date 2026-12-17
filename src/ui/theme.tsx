import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useColorScheme, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';

// each palette is a warm neutral ramp plus the tomato and basil accents.
// red and green fill buttons and badges. redText and greenText sit on a surface.
const light = {
  paper: '#F5F5F3',
  surface: '#FFFFFF',
  soft: '#F2F2EF',
  raised: '#FFFFFF',
  ink: '#191917',
  onInk: '#FFFFFF',
  muted: '#686863',
  line: '#E7E7E3',
  red: '#D6341D',
  redText: '#D6341D',
  redDeep: '#A62514',
  tint: '#FFEEE9',
  green: '#146847',
  greenText: '#146847',
  sage: '#E5F4EC',
  cream: '#FFF4D9',
  onCream: '#191917',
  white: '#FFFFFF',
  shade: '#19191766',
  glass: '#FFFFFFF5',
  fade: '#FFFFFF00',
  avatars: ['#FFD5BD', '#D4EDE2', '#FFE7A3', '#D8E6FC', '#E5DBFA', '#FFD5DF'],
};
export type Colors = typeof light;

const dark: Colors = {
  paper: '#121210',
  surface: '#1C1C1A',
  soft: '#2A2A27',
  raised: '#4A4A45',
  ink: '#F5F4EF',
  onInk: '#191917',
  muted: '#A5A49C',
  line: '#353531',
  red: '#D6341D',
  redText: '#FF7B5F',
  redDeep: '#A62514',
  tint: '#3A1B14',
  green: '#1B7F57',
  greenText: '#63D69E',
  sage: '#183224',
  cream: '#3A2F14',
  onCream: '#F3D27A',
  white: '#FFFFFF',
  shade: '#000000A6',
  glass: '#1C1C1AF2',
  fade: '#1C1C1A00',
  avatars: ['#6B3F2A', '#2B5444', '#6B5620', '#2F4A70', '#4A3D73', '#6E3245'],
};

const lightShadows = {
  control: '0 1px 3px #211F1912, 0 4px 12px #211F191A',
  paper: '0 1px 3px #211F1908, 0 2px 10px #211F1904',
  action: '0 6px 18px #1A0B0826',
  segment: '0 1px 5px #1919171C',
};
export type Shadows = typeof lightShadows;

// a dark surface already separates from the page. shadows only lift floating controls.
const darkShadows: Shadows = {
  control: '0 1px 3px #00000052, 0 4px 12px #00000066',
  paper: '0 0 0 #00000000',
  action: '0 6px 18px #00000073',
  segment: '0 1px 4px #00000066',
};

export type Scheme = 'light' | 'dark';
const palettes = { light, dark };
const shadowSets = { light: lightShadows, dark: darkShadows };

export function useScheme(): Scheme {
  return useColorScheme() === 'dark' ? 'dark' : 'light';
}

export function useColors() {
  return palettes[useScheme()];
}

// build a style sheet once per appearance. the returned hook reads the current one.
export function themed<T>(create: (colors: Colors, shadows: Shadows) => T) {
  const sheets: Partial<Record<Scheme, T>> = {};
  return function useThemed() {
    const scheme = useScheme();
    return (sheets[scheme] ??= create(palettes[scheme], shadowSets[scheme]));
  };
}

export const fonts = {
  regular: 'DMSans_400Regular',
  medium: 'DMSans_500Medium',
  bold: 'DMSans_700Bold',
  black: 'DMSans_900Black',
  logo: 'Fraunces_900Black_Italic',
};
export const hit: ViewStyle = {
  minHeight: 44,
  minWidth: 44,
  alignItems: 'center',
  justifyContent: 'center',
};

export function feedback(kind: 'select' | 'add' = 'select') {
  if (process.env.EXPO_OS === 'web') return;
  void (
    kind === 'add'
      ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
      : Haptics.selectionAsync()
  ).catch(() => {});
}

export function Button({
  label,
  onPress,
  disabled,
  tone = 'ink',
  icon,
  detail,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: 'ink' | 'red' | 'soft' | 'green';
  icon?: ReactNode;
  detail?: string;
}) {
  const colors = useColors();
  const text = disabled
    ? colors.muted
    : tone === 'soft'
      ? colors.ink
      : tone === 'ink'
        ? colors.onInk
        : colors.white;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={detail ? { text: detail } : undefined}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={() => {
        feedback();
        onPress();
      }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: disabled ? colors.line : colors[tone] },
        detail && { justifyContent: 'space-between' },
        pressed && styles.pressed,
      ]}
    >
      {icon}
      <Text style={[styles.label, { color: text }]}>{label}</Text>
      {detail ? <Text style={[styles.label, styles.number, { color: text }]}>{detail}</Text> : null}
    </Pressable>
  );
}
const styles = StyleSheet.create({
  button: {
    minHeight: 54,
    paddingVertical: 14,
    paddingHorizontal: 20,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    borderRadius: 32,
  },
  pressed: { opacity: 0.84, transform: [{ scale: 0.985 }] },
  label: {
    fontFamily: fonts.bold,
    fontSize: 17,
    letterSpacing: -0.35,
    flexShrink: 1,
    textAlign: 'center',
  },
  number: { fontVariant: ['tabular-nums'], flexShrink: 0 },
});

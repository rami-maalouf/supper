import { Host, Switch } from '@expo/ui';
import { Switch as WebSwitch } from 'react-native';
import { useColors, useScheme } from './theme';

type Props = {
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  accessibilityLabel: string;
};

export function Toggle({ accessibilityLabel, ...props }: Props) {
  const colors = useColors();
  const scheme = useScheme();
  if (process.env.EXPO_OS === 'web') {
    // react-native-web tints the active thumb teal by default. react-native's types omit the prop.
    const thumb = { thumbColor: colors.white, activeThumbColor: colors.white };
    return (
      <WebSwitch
        style={{ width: 48, height: 30 }}
        {...thumb}
        {...props}
        accessibilityLabel={accessibilityLabel}
        trackColor={{ true: colors.green, false: colors.line }}
      />
    );
  }
  return (
    <Host
      matchContents
      colorScheme={scheme}
      seedColor={colors.green}
      accessibilityLabel={accessibilityLabel}
    >
      <Switch {...props} testID={accessibilityLabel} />
    </Host>
  );
}

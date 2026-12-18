import { useEffect } from 'react';
import { Slot, useGlobalSearchParams, usePathname } from 'expo-router';
import * as Linking from 'expo-linking';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { ActivityIndicator, Appearance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { DMSans_400Regular } from '@expo-google-fonts/dm-sans/400Regular';
import { DMSans_500Medium } from '@expo-google-fonts/dm-sans/500Medium';
import { DMSans_700Bold } from '@expo-google-fonts/dm-sans/700Bold';
import { DMSans_900Black } from '@expo-google-fonts/dm-sans/900Black';
import { Fraunces_900Black_Italic } from '@expo-google-fonts/fraunces/900Black_Italic';
import { useColors, useScheme } from '../ui/theme';
import { Header } from '../ui/navigation';
import { BagProvider } from '../data/bag';

function appearanceFromUrl(url: string | null) {
  if (!url) return undefined;
  const query = url.split('?')[1]?.split('#')[0];
  if (!query) return undefined;
  return new URLSearchParams(query).get('appearance') ?? undefined;
}

export default function Layout() {
  const [loaded, error] = useFonts({
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_700Bold,
    DMSans_900Black,
    Fraunces_900Black_Italic,
  });
  const { appearance: paramAppearance } = useGlobalSearchParams<{ appearance?: string }>();
  const linkingUrl = Linking.useLinkingURL();
  const requestedAppearance = paramAppearance ?? appearanceFromUrl(linkingUrl);
  useEffect(() => {
    if (process.env.EXPO_OS === 'web' || !requestedAppearance) return;
    if (requestedAppearance === 'dark' || requestedAppearance === 'light') {
      Appearance.setColorScheme(requestedAppearance);
    } else if (requestedAppearance === 'system' || requestedAppearance === 'auto') {
      Appearance.setColorScheme('unspecified');
    }
  }, [requestedAppearance]);
  const colors = useColors();
  const scheme = useScheme();
  useEffect(() => {
    // paint the window behind the app. it shows during sheets, rotation and overscroll.
    void SystemUI.setBackgroundColorAsync(colors.paper);
    if (process.env.EXPO_OS === 'web') document.documentElement.style.colorScheme = scheme;
  }, [colors, scheme]);
  const path = usePathname();
  const role = path === '/kitchen' ? 'kitchen' : path === '/courier' ? 'courier' : 'customer';
  if (error) throw error;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={['left', 'right']}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      {loaded ? (
        <BagProvider>
          {role !== 'customer' ? <Header role={role} /> : null}
          <Slot />
        </BagProvider>
      ) : (
        <ActivityIndicator style={{ flex: 1 }} color={colors.redText} />
      )}
    </SafeAreaView>
  );
}

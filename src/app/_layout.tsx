import '@/global.css';
import { useEffect } from 'react';
import { DefaultTheme, ThemeProvider, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { ToastProvider } from '@/components/ui/toast';
import { OfflineProvider } from '@/components/offline/offline-provider';
import {
  AppSettingsProvider,
  useAppSettings,
} from '@/components/settings/app-settings-provider';
import { initDatabase } from '@/database';

SplashScreen.preventAutoHideAsync();

function AppNavigator() {
  const { colors } = useAppSettings();

  return (
    <ThemeProvider value={DefaultTheme}>
      <StatusBar style="dark" />
      <AnimatedSplashOverlay />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.ink,
          headerTitleStyle: { fontWeight: '700', fontSize: 16, color: colors.ink },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.bg },
          animation: 'fade',
          animationDuration: 220,
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="overview" options={{ headerShown: false }} />
        <Stack.Screen name="pos" options={{ headerShown: false }} />
        <Stack.Screen name="cashier" options={{ headerShown: false }} />
        <Stack.Screen name="cash-history" options={{ headerShown: false }} />
        <Stack.Screen name="inventory" options={{ headerShown: false }} />
        <Stack.Screen name="stock-history" options={{ headerShown: false }} />
        <Stack.Screen name="settings" options={{ headerShown: false }} />
        <Stack.Screen name="products/new" options={{ title: 'Add Product' }} />
        <Stack.Screen name="products/[id]" options={{ title: 'Product Details' }} />
        <Stack.Screen name="utang/index" options={{ headerShown: false }} />
        <Stack.Screen name="utang/new" options={{ title: 'New Utang Transaction' }} />
        <Stack.Screen name="utang/[id]" options={{ title: 'Customer Profile' }} />
      </Stack>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  useEffect(() => {
    initDatabase().catch((err) => {
      console.warn('[RootLayout] Database init error:', err);
    });
  }, []);

  return (
    <SafeAreaProvider>
      <AppSettingsProvider>
        <ToastProvider>
          <OfflineProvider>
            <AppNavigator />
          </OfflineProvider>
        </ToastProvider>
      </AppSettingsProvider>
    </SafeAreaProvider>
  );
}

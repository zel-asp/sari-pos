import '@/global.css';
import { useEffect } from 'react';
import { DarkTheme, DefaultTheme, ThemeProvider, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { ToastProvider } from '@/components/ui/toast';
import { OfflineProvider } from '@/components/offline/offline-provider';
import { initDatabase } from '@/database';

import { SafeAreaProvider } from 'react-native-safe-area-context';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();

  useEffect(() => {
    initDatabase().catch((err) => {
      console.warn('[RootLayout] Database init error:', err);
    });
  }, []);

  return (
    <SafeAreaProvider>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <ToastProvider>
          <OfflineProvider>
          <AnimatedSplashOverlay />
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: '#FFFFFF' },
              headerTintColor: '#111827',
              headerTitleStyle: { fontWeight: '600', fontSize: 16, color: '#111827' },
              headerShadowVisible: false,
              contentStyle: { backgroundColor: '#F8F9FA' },
            }}
          >
            <Stack.Screen name="index" options={{ headerShown: false }} />
            <Stack.Screen name="pos" options={{ headerShown: false }} />
            <Stack.Screen name="cashier" options={{ headerShown: false }} />
            <Stack.Screen name="cash-history" options={{ headerShown: false }} />
            <Stack.Screen name="inventory" options={{ headerShown: false }} />
            <Stack.Screen name="products/new" options={{ title: 'Add Product' }} />
            <Stack.Screen name="products/[id]" options={{ title: 'Product Details' }} />
            <Stack.Screen name="utang/index" options={{ headerShown: false }} />
            <Stack.Screen name="utang/new" options={{ title: 'New Utang Transaction' }} />
            <Stack.Screen name="utang/[id]" options={{ title: 'Customer Profile' }} />
          </Stack>
          </OfflineProvider>
        </ToastProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

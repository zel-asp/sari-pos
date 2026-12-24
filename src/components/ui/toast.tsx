import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { FontAwesome, FontAwesome5 } from '@expo/vector-icons';
import { useAppSettings } from '@/components/settings/app-settings-provider';
import { DS } from '@/constants/design-system';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastOptions {
  type?: ToastType;
  title: string;
  message?: string;
  duration?: number;
}

interface ToastContextValue {
  show: (options: ToastOptions) => void;
  success: (title: string, message?: string) => void;
  error: (title: string, message?: string) => void;
  warning: (title: string, message?: string) => void;
  info: (title: string, message?: string) => void;
  hide: () => void;
}

interface ToastOverlayContextValue {
  toast: ToastOptions | null;
  opacity: Animated.Value;
  translateY: Animated.Value;
  hide: () => void;
  topModalId: string | null;
  registerModal: (id: string) => void;
  unregisterModal: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);
const ToastOverlayContext = createContext<ToastOverlayContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}

export function useToastOverlay(): ToastOverlayContextValue | null {
  return useContext(ToastOverlayContext);
}

export function ToastBanner() {
  const { colors } = useAppSettings();
  const overlay = useToastOverlay();

  if (!overlay || !overlay.toast) return null;

  const { toast, opacity, translateY, hide } = overlay;

  const accent = (() => {
    switch (toast.type) {
      case 'success':
        return { icon: 'check-circle', color: colors.success, bg: colors.successSoft };
      case 'error':
        return { icon: 'exclamation-circle', color: colors.danger, bg: colors.dangerSoft };
      case 'warning':
        return { icon: 'exclamation-triangle', color: colors.warning, bg: colors.warningSoft };
      case 'info':
      default:
        return { icon: 'info-circle', color: colors.primary, bg: colors.primarySoft };
    }
  })();

  return (
    <View pointerEvents="box-none" style={styles.toastLayer}>
      <Animated.View
        pointerEvents="auto"
        style={[
          styles.toastContainer,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            opacity,
            transform: [{ translateY }],
          },
        ]}
      >
        <Pressable onPress={hide} style={styles.toastInner}>
          <View style={[styles.iconBox, { backgroundColor: accent.bg }]}>
            <FontAwesome5 name={accent.icon} size={14} color={accent.color} />
          </View>
          <View style={styles.textBox}>
            <Text style={[styles.toastTitle, { color: colors.ink }]}>
              {toast.title}
            </Text>
            {toast.message ? (
              <Text
                style={[styles.toastMessage, { color: colors.inkSecondary }]}
                numberOfLines={2}
              >
                {toast.message}
              </Text>
            ) : null}
          </View>
          <Pressable onPress={hide} hitSlop={10} style={styles.closeBtn}>
            <FontAwesome name="times" size={13} color={colors.inkMuted} />
          </Pressable>
        </Pressable>
      </Animated.View>
    </View>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastOptions | null>(null);
  const [modalStack, setModalStack] = useState<string[]>([]);
  const [opacity] = useState(() => new Animated.Value(0));
  const [translateY] = useState(() => new Animated.Value(-24));
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const registerModal = useCallback((id: string) => {
    setModalStack((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const unregisterModal = useCallback((id: string) => {
    setModalStack((prev) => prev.filter((item) => item !== id));
  }, []);

  const hide = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: -24,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) setToast(null);
    });
  }, [opacity, translateY]);

  const show = useCallback(
    (options: ToastOptions) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setToast(options);
      opacity.setValue(0);
      translateY.setValue(-24);

      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 220,
          useNativeDriver: true,
        }),
        Animated.spring(translateY, {
          toValue: 0,
          useNativeDriver: true,
          speed: 22,
          bounciness: 6,
        }),
      ]).start();

      timerRef.current = setTimeout(hide, options.duration ?? 3000);
    },
    [hide, opacity, translateY],
  );

  const success = useCallback(
    (title: string, message?: string) => {
      show({ type: 'success', title, message });
    },
    [show],
  );

  const error = useCallback(
    (title: string, message?: string) => {
      show({ type: 'error', title, message });
    },
    [show],
  );

  const warning = useCallback(
    (title: string, message?: string) => {
      show({ type: 'warning', title, message });
    },
    [show],
  );

  const info = useCallback(
    (title: string, message?: string) => {
      show({ type: 'info', title, message });
    },
    [show],
  );

  const toastValue = useMemo<ToastContextValue>(
    () => ({ show, success, error, warning, info, hide }),
    [show, success, error, warning, info, hide],
  );

  const topModalId = modalStack.length > 0 ? modalStack[modalStack.length - 1] : null;

  const overlayValue = useMemo<ToastOverlayContextValue>(
    () => ({ toast, opacity, translateY, hide, topModalId, registerModal, unregisterModal }),
    [toast, opacity, translateY, hide, topModalId, registerModal, unregisterModal],
  );

  const isWebClient = Platform.OS === 'web' && typeof document !== 'undefined';

  return (
    <ToastContext.Provider value={toastValue}>
      <ToastOverlayContext.Provider value={overlayValue}>
        {children}
        {isWebClient
          ? createPortal(<ToastBanner />, document.body)
          : modalStack.length === 0
            ? <ToastBanner />
            : null}
      </ToastOverlayContext.Provider>
    </ToastContext.Provider>
  );
}

const styles = StyleSheet.create({
  toastLayer: {
    position: Platform.OS === 'web' ? ('fixed' as any) : 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 2147483647,
    elevation: 999,
    alignItems: 'center',
    paddingTop: Platform.OS === 'web' ? 18 : 52,
    paddingHorizontal: 16,
  },
  toastContainer: {
    borderRadius: 16,
    borderWidth: 1,
    maxWidth: 440,
    width: '100%',
    ...DS.floatingShadow,
  },
  toastInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  iconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textBox: {
    flex: 1,
  },
  toastTitle: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  toastMessage: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
    lineHeight: 16,
  },
  closeBtn: {
    padding: 6,
    marginLeft: 6,
  },
});

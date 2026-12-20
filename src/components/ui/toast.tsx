import React, { createContext, useContext, useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  Animated,
  StyleSheet,
  Pressable,
  Platform,
} from 'react-native';
import { FontAwesome5, FontAwesome } from '@expo/vector-icons';
import { DS } from '@/constants/design-system';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastOptions {
  type?: ToastType;
  title: string;
  message?: string;
  duration?: number;
}

interface ToastContextType {
  show: (options: ToastOptions) => void;
  success: (title: string, message?: string) => void;
  error: (title: string, message?: string) => void;
  warning: (title: string, message?: string) => void;
  info: (title: string, message?: string) => void;
  hide: () => void;
}

const ToastContext = createContext<ToastContextType | null>(null);

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
}

interface ToastState extends ToastOptions {
  id: number;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const [opacity] = useState(() => new Animated.Value(0));
  const [translateY] = useState(() => new Animated.Value(-24));
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }

    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 0,
        duration: 180,
        useNativeDriver: Platform.OS !== 'web',
      }),
      Animated.timing(translateY, {
        toValue: -16,
        duration: 180,
        useNativeDriver: Platform.OS !== 'web',
      }),
    ]).start(() => {
      setToast(null);
    });
  }, [opacity, translateY]);

  const show = useCallback(
    (options: ToastOptions) => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
      }

      setToast({
        ...options,
        type: options.type || 'info',
        id: Date.now(),
      });

      opacity.setValue(0);
      translateY.setValue(-24);

      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 200,
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.spring(translateY, {
          toValue: 0,
          friction: 8,
          tension: 70,
          useNativeDriver: Platform.OS !== 'web',
        }),
      ]).start();

      const duration = options.duration ?? (options.type === 'error' ? 4200 : 2800);
      hideTimerRef.current = setTimeout(() => {
        hide();
      }, duration);
    },
    [hide, opacity, translateY]
  );

  const success = useCallback((title: string, message?: string) => {
    show({ type: 'success', title, message });
  }, [show]);

  const error = useCallback((title: string, message?: string) => {
    show({ type: 'error', title, message });
  }, [show]);

  const warning = useCallback((title: string, message?: string) => {
    show({ type: 'warning', title, message });
  }, [show]);

  const info = useCallback((title: string, message?: string) => {
    show({ type: 'info', title, message });
  }, [show]);

  const getToastIcon = (type: ToastType) => {
    switch (type) {
      case 'success':
        return <FontAwesome5 name="check-circle" size={16} color="#10B981" />;
      case 'error':
        return <FontAwesome5 name="exclamation-circle" size={16} color="#F87171" />;
      case 'warning':
        return <FontAwesome5 name="exclamation-triangle" size={14} color="#FBBF24" />;
      case 'info':
      default:
        return <FontAwesome5 name="info-circle" size={16} color="#60A5FA" />;
    }
  };

  return (
    <ToastContext.Provider value={{ show, success, error, warning, info, hide }}>
      {children}
      {toast && (
        <Animated.View
          style={[
            styles.toastContainer,
            {
              opacity,
              transform: [{ translateY }],
            },
          ]}
        >
          <Pressable onPress={hide} style={styles.toastInner}>
            <View style={styles.iconBox}>{getToastIcon(toast.type || 'info')}</View>
            <View style={styles.textBox}>
              <Text style={styles.toastTitle}>{toast.title}</Text>
              {toast.message ? (
                <Text style={styles.toastMessage} numberOfLines={2}>
                  {toast.message}
                </Text>
              ) : null}
            </View>
            <Pressable onPress={hide} hitSlop={10} style={styles.closeBtn}>
              <FontAwesome name="times" size={13} color="#6B7280" />
            </Pressable>
          </Pressable>
        </Animated.View>
      )}
    </ToastContext.Provider>
  );
}

const styles = StyleSheet.create({
  toastContainer: {
    position: 'absolute',
    top: Platform.OS === 'web' ? 18 : 52,
    left: 16,
    right: 16,
    zIndex: 99999,
    borderRadius: 12,
    backgroundColor: DS.colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: DS.colors.activeBorder,
    maxWidth: 440,
    alignSelf: 'center',
    width: '92%',
    ...DS.floatingShadow,
  },
  toastInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  iconBox: {
    marginRight: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textBox: {
    flex: 1,
  },
  toastTitle: {
    color: DS.colors.ink,
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  toastMessage: {
    color: '#4B5563',
    fontSize: 12,
    fontWeight: '400',
    marginTop: 2,
    lineHeight: 16,
  },
  closeBtn: {
    marginLeft: 8,
    padding: 4,
  },
});

export const DS = {
  colors: {
    bg: '#F8F9FA',
    surface: '#FFFFFF',
    surfaceSubtle: '#F3F4F6',
    activeSurface: '#E5E7EB',
    activeBorder: '#D1D5DB',
    cardMuted: '#EEF0F3',
    border: '#E5E7EB',
    borderStrong: '#D1D5DB',
    divider: '#F3F4F6',

    ink: '#111827',
    inkSecondary: '#6B7280',
    inkMuted: '#9CA3AF',

    primary: '#059669',
    primaryDark: '#047857',
    primarySoft: '#ECFDF5',

    dark: '#111827',

    danger: '#DC2626',
    dangerSoft: '#FEF2F2',

    warning: '#D97706',
    warningDark: '#B45309',
    warningSoft: '#FFFBEB',

    info: '#2563EB',
    infoSoft: '#EFF6FF',
  },
  radius: {
    sm: 8,
    md: 12,
    lg: 16,
    full: 999,
  },
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    xxl: 24,
  },
  layout: {
    maxWidth: 960,
    dashboardMaxWidth: 880,
    formMaxWidth: 720,
    sidebarWidth: 232,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  subtleShadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  floatingShadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 8,
  },
} as const;

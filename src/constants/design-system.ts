export interface ThemeColors {
  bg: string;
  surface: string;
  surfaceSubtle: string;
  surfaceElevated: string;
  activeSurface: string;
  activeBorder: string;
  cardMuted: string;
  border: string;
  borderStrong: string;
  divider: string;

  ink: string;
  inkSecondary: string;
  inkMuted: string;
  inkOnPrimary: string;

  primary: string;
  primaryDark: string;
  primaryLight: string;
  primarySoft: string;
  navy: string;
  navyDeep: string;

  dark: string;

  success: string;
  successSoft: string;

  danger: string;
  dangerSoft: string;

  warning: string;
  warningDark: string;
  warningSoft: string;

  info: string;
  infoSoft: string;

  overlay: string;
}

export const LIGHT_COLORS: ThemeColors = {
  bg: '#F4F5F7',
  surface: '#FFFFFF',
  surfaceSubtle: '#F2F3F5',
  surfaceElevated: '#FFFFFF',
  activeSurface: '#E7ECF1',
  activeBorder: '#B9C4D0',
  cardMuted: '#E6E9EE',
  border: '#E4E7EC',
  borderStrong: '#CBD2DA',
  divider: '#EEF0F3',

  ink: '#1C242D',
  inkSecondary: '#5D6773',
  inkMuted: '#8D96A2',
  inkOnPrimary: '#FFFFFF',

  primary: '#23303E',
  primaryDark: '#1A242F',
  primaryLight: '#334558',
  primarySoft: '#ECEFF3',
  navy: '#23303E',
  navyDeep: '#1A242F',

  dark: '#1C242D',

  success: '#2E7D5B',
  successSoft: '#EDF7F2',

  danger: '#C94A4A',
  dangerSoft: '#FDF2F2',

  warning: '#B87D2B',
  warningDark: '#8F5E1A',
  warningSoft: '#FBF6EC',

  info: '#526273',
  infoSoft: '#EEF1F5',

  overlay: 'rgba(28, 36, 45, 0.45)',
};

export const DS = {
  colors: LIGHT_COLORS,
  radius: {
    sm: 10,
    md: 14,
    lg: 18,
    xl: 22,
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
    dashboardMaxWidth: 900,
    formMaxWidth: 740,
    sidebarWidth: 248,
    bottomNavHeight: 66,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E4E7EC',
  },
  subtleShadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  floatingShadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 20,
    elevation: 10,
  },
} as const;

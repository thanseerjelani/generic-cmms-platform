import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';

import { CmtiLogo } from '../../src/components/branding/CmtiLogo';
import { Button } from '../../src/components/ui/Button';
import { Icon } from '../../src/components/ui/Icon';
import { TextField, type TextInputInstance } from '../../src/components/ui/TextField';
import { THEME, useAppTheme } from '../../src/constants/theme';
import { getMeApi, loginApi } from '../../src/features/auth/api/auth.api';
import { type LoginFormData, loginSchema } from '../../src/features/auth/schemas/auth.schema';
import { hasTechnicianMobileAccess } from '../../src/features/auth/utils/roleGuard';
import { clearAuthTokens, saveAccessToken } from '../../src/lib/storage/secure-store';
import { useAuthStore } from '../../src/store/auth.store';

export default function LoginScreen() {
  const router = useRouter();
  const setSession = useAuthStore((state) => state.setSession);
  const theme = useAppTheme();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const passwordInputRef = useRef<TextInputInstance>(null);

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(18)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 420,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 420,
        useNativeDriver: true,
      }),
    ]).start();
  }, [fadeAnim, slideAnim]);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmit = async (data: LoginFormData) => {
    try {
      setErrorMessage(null);

      const tokenResp = await loginApi({
        email: data.email.trim(),
        password: data.password,
      });
      const accessToken = tokenResp.access_token;
      const meResp = await getMeApi(accessToken);

      if (!hasTechnicianMobileAccess(meResp.roles)) {
        await clearAuthTokens();
        setErrorMessage(
          'This mobile app is for Technicians only. Please sign in with a Technician account.'
        );
        return;
      }

      if (meResp.user.status !== 'ACTIVE') {
        await clearAuthTokens();
        setErrorMessage('Your account is inactive. Please contact your supervisor.');
        return;
      }

      await saveAccessToken(accessToken);
      setSession(accessToken, meResp.user, meResp.roles, meResp.effective_permissions);
      router.replace('/(app)/(tabs)');
    } catch (err: unknown) {
      const errObj = err as {
        response?: { status?: number; data?: { message?: string } };
        code?: string;
        message?: string;
      };
      if (errObj.response?.status === 401) {
        setErrorMessage('Invalid email or password.');
      } else if (
        errObj.code === 'ECONNABORTED' ||
        errObj.message?.includes('Network Error')
      ) {
        setErrorMessage('Unable to connect to server. Please check your Wi-Fi connection.');
      } else {
        setErrorMessage(
          errObj.response?.data?.message || 'Unable to sign in. Please try again.'
        );
      }
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.background }]}>
      <StatusBar style="light" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flexOne}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          bounces={false}
          showsVerticalScrollIndicator={false}
        >
          {/* Layered Industrial Hero Banner */}
          <SafeAreaView edges={['top']} style={styles.heroSafe}>
            <View style={styles.heroDecorCircleLg} />
            <View style={styles.heroDecorCircleSm} />
            <View style={styles.heroGridLineTop} />
            <View style={styles.heroGridLineBottom} />

            <View style={styles.heroContent}>
              <View style={styles.emblemGlow}>
                <View style={styles.logoTile}>
                  <Image
                    source={require('../../assets/branding/maintops-logo-2.png')}
                    style={styles.logoImg}
                  />
                </View>
              </View>

              <View style={styles.wordmarkRow}>
                <Text style={styles.brandMaint}>Maint</Text>
                <Text style={styles.brandOps}>Ops</Text>
              </View>
              <Text style={styles.heroTagline}>Field Maintenance</Text>
            </View>
          </SafeAreaView>

          {/* Overlapping Elevated Login Card */}
          <View style={styles.lowerBody}>
            <Animated.View
              style={[
                styles.card,
                {
                  backgroundColor: theme.colors.card,
                  borderColor: theme.colors.cardBorder,
                  opacity: fadeAnim,
                  transform: [{ translateY: slideAnim }],
                },
              ]}
            >
              <View style={[styles.cardAccentBar, { backgroundColor: theme.colors.primary }]} />

              <View style={styles.cardHeader}>
                <Text style={[styles.welcomeTitle, { color: theme.colors.textPrimary }]}>
                  Welcome back
                </Text>
                <Text style={[styles.welcomeSubtitle, { color: theme.colors.textMuted }]}>
                  Sign in to start your shift
                </Text>
              </View>

              {errorMessage ? (
                <View
                  style={[
                    styles.alertBox,
                    {
                      backgroundColor: theme.colors.dangerBg,
                      borderColor: theme.colors.dangerBorder,
                    },
                  ]}
                >
                  <Icon name="alert" size={18} color={theme.colors.danger} />
                  <Text style={[styles.alertMessage, { color: theme.colors.dangerText }]}>
                    {errorMessage}
                  </Text>
                </View>
              ) : null}

              <View style={styles.formArea}>
                <Controller
                  control={control}
                  name="email"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <TextField
                      label="Work Email"
                      placeholder="technician@plant.com"
                      leftIcon={<Icon name="mail" size={18} color={theme.colors.textMuted} />}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoComplete="email"
                      autoCorrect={false}
                      returnKeyType="next"
                      blurOnSubmit={false}
                      onSubmitEditing={() => passwordInputRef.current?.focus()}
                      onBlur={onBlur}
                      onChangeText={onChange}
                      value={value}
                      error={errors.email?.message}
                    />
                  )}
                />

                <Controller
                  control={control}
                  name="password"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <TextField
                      ref={passwordInputRef}
                      label="Password"
                      placeholder="Enter your password"
                      leftIcon={<Icon name="lock" size={18} color={theme.colors.textMuted} />}
                      isPassword
                      autoCapitalize="none"
                      returnKeyType="done"
                      onSubmitEditing={() => void handleSubmit(onSubmit)()}
                      onBlur={onBlur}
                      onChangeText={onChange}
                      value={value}
                      error={errors.password?.message}
                    />
                  )}
                />

                <Button
                  title={isSubmitting ? 'Signing In...' : 'Sign In'}
                  variant="primary"
                  size="lg"
                  onPress={() => void handleSubmit(onSubmit)()}
                  isLoading={isSubmitting}
                  rightIcon={
                    <Icon name="chevronRight" size={18} color={theme.colors.primaryText} />
                  }
                  style={styles.submitButton}
                />
              </View>
            </Animated.View>

            {/* Balanced Bottom Help + Branding Footer */}
            <SafeAreaView edges={['bottom']} style={styles.footerSafe}>
              <View
                style={[
                  styles.helpPill,
                  {
                    backgroundColor: theme.colors.neutralBadgeBg,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
              >
                <Text style={[styles.helpText, { color: theme.colors.textSecondary }]}>
                  Need access or password help? Contact your supervisor.
                </Text>
              </View>
              <CmtiLogo style={styles.cmtiLogo} />
            </SafeAreaView>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  flexOne: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  heroSafe: {
    backgroundColor: '#0F172A',
    paddingTop: THEME.spacing.xl,
    paddingBottom: 56,
    paddingHorizontal: THEME.spacing.xl,
    overflow: 'hidden',
    position: 'relative',
  },
  heroDecorCircleLg: {
    position: 'absolute',
    top: -60,
    right: -40,
    width: 210,
    height: 210,
    borderRadius: 105,
    backgroundColor: 'rgba(37, 99, 235, 0.16)',
  },
  heroDecorCircleSm: {
    position: 'absolute',
    bottom: -50,
    left: -30,
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(59, 130, 246, 0.10)',
  },
  heroGridLineTop: {
    position: 'absolute',
    top: 44,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  heroGridLineBottom: {
    position: 'absolute',
    bottom: 34,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  heroContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemGlow: {
    padding: 8,
    borderRadius: 24,
    backgroundColor: 'rgba(37, 99, 235, 0.22)',
    marginBottom: THEME.spacing.md,
  },
  logoTile: {
    width: 60,
    height: 60,
    borderRadius: 18,
    backgroundColor: THEME.colors.card,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 6,
  },
  logoImg: {
    width: 38,
    height: 38,
    resizeMode: 'contain',
  },
  wordmarkRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  brandMaint: {
    fontSize: 30,
    fontWeight: '800',
    color: '#60A5FA',
    letterSpacing: -0.6,
  },
  brandOps: {
    fontSize: 30,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.6,
  },
  heroTagline: {
    marginTop: 4,
    fontSize: THEME.fontSize.sm,
    color: '#CBD5E1',
    fontWeight: '500',
  },
  lowerBody: {
    flex: 1,
    paddingHorizontal: THEME.spacing.lg,
    marginTop: -30,
    justifyContent: 'space-between',
  },
  card: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    backgroundColor: THEME.colors.card,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    padding: THEME.spacing.xl,
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 5,
  },
  cardAccentBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 4,
    backgroundColor: THEME.colors.primary,
  },
  cardHeader: {
    marginTop: 4,
    marginBottom: THEME.spacing.lg,
    gap: 2,
  },
  welcomeTitle: {
    fontSize: THEME.fontSize.xl,
    fontWeight: '800',
    color: THEME.colors.textPrimary,
    letterSpacing: -0.4,
  },
  welcomeSubtitle: {
    fontSize: THEME.fontSize.sm,
    color: THEME.colors.textMuted,
  },
  alertBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    backgroundColor: THEME.colors.dangerBg,
    borderWidth: 1,
    borderColor: THEME.colors.dangerBorder,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.md,
  },
  alertMessage: {
    flex: 1,
    fontSize: THEME.fontSize.xs,
    fontWeight: '600',
    color: THEME.colors.dangerText,
    lineHeight: 18,
  },
  formArea: {
    width: '100%',
  },
  submitButton: {
    marginTop: THEME.spacing.xs,
    minHeight: 54,
    borderRadius: 14,
  },
  footerSafe: {
    alignItems: 'center',
    paddingTop: THEME.spacing.xl,
    paddingBottom: THEME.spacing.md,
    gap: THEME.spacing.lg,
  },
  helpPill: {
    backgroundColor: THEME.colors.neutralBadgeBg,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    borderRadius: THEME.borderRadius.full,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: 8,
  },
  helpText: {
    fontSize: THEME.fontSize.xs,
    color: THEME.colors.textSecondary,
    textAlign: 'center',
    fontWeight: '500',
  },
  cmtiLogo: {
    opacity: 0.9,
  },
});

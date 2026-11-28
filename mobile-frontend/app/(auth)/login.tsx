import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  KeyboardAvoidingView,
  Modal,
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

import { MaintOpsLogo } from '../../src/components/branding/MaintOpsLogo';
import { CmtiLogo } from '../../src/components/branding/CmtiLogo';
import { Button } from '../../src/components/ui/Button';
import { TextField } from '../../src/components/ui/TextField';
import { type LoginFormData, loginSchema } from '../../src/features/auth/schemas/auth.schema';
import { loginApi, getMeApi } from '../../src/features/auth/api/auth.api';
import { saveAccessToken } from '../../src/lib/storage/secure-store';
import { useAuthStore } from '../../src/store/auth.store';

export default function LoginScreen() {
  const router = useRouter();
  const setSession = useAuthStore((state) => state.setSession);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.1,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 700,
          useNativeDriver: true,
        }),
      ])
    );
    pulseLoop.start();
    return () => pulseLoop.stop();
  }, [pulseAnim]);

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

      // 1. Authenticate with backend API
      const tokenResp = await loginApi(data);
      const accessToken = tokenResp.access_token;

      // 2. Fetch authenticated user profile, roles, and permissions
      const meResp = await getMeApi(accessToken);

      // 3. Role & Permission Verification for field operations
      const isTechnician =
        meResp.roles?.some(
          (r) =>
            r.code === 'TECHNICIAN' ||
            r.code === 'OPERATOR_TECHNICIAN' ||
            r.code === 'OPERATOR'
        ) ||
        meResp.effective_permissions?.includes('work_orders.execute') ||
        meResp.effective_permissions?.includes('work_orders.read');

      if (!isTechnician) {
        setErrorMessage('This app is for technicians only. Please contact your admin.');
        return;
      }

      // Check account active status
      if (meResp.user.status !== 'ACTIVE') {
        setErrorMessage('Your account is inactive. Please contact your supervisor.');
        return;
      }

      // 4. Save token to hardware-encrypted SecureStore
      await saveAccessToken(accessToken);

      // 5. Update global Zustand session store
      setSession(
        accessToken,
        meResp.user,
        meResp.roles,
        meResp.effective_permissions
      );

      // 6. Navigate to Technician Welcome Dashboard
      router.replace('/(app)/(tabs)');
    } catch (err: any) {
      console.error('Login error:', err);
      if (err.response?.status === 401) {
        setErrorMessage('Invalid email or password.');
      } else if (err.code === 'ECONNABORTED' || err.message?.includes('Network Error')) {
        setErrorMessage('Unable to connect to server. Please check your network.');
      } else {
        setErrorMessage('Unable to sign in. Please try again.');
      }
    }
  };

  const year = new Date().getFullYear();

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Main Card Container matching web frontend mobile layout */}
          <View style={styles.contentWrapper}>
            {/* Top Official Brand Logo */}
            <View style={styles.brandContainer}>
              <MaintOpsLogo size="md" showDescriptor />
            </View>

            {/* Header Titles */}
            <View style={styles.headerTitles}>
              <Text style={styles.title}>Sign in to workspace</Text>
              <Text style={styles.subtitle}>
                Use your assigned plant credentials to continue.
              </Text>
            </View>

            {/* Error Alert Banner matching web frontend Alert */}
            {errorMessage && (
              <View style={styles.alertCard}>
                <View style={styles.alertDot} />
                <View style={styles.alertTextWrap}>
                  <Text style={styles.alertTitle}>Authentication Failed</Text>
                  <Text style={styles.alertMessage}>{errorMessage}</Text>
                </View>
              </View>
            )}

            {/* Login Form */}
            <View style={styles.form}>
              <Controller
                control={control}
                name="email"
                render={({ field: { onChange, onBlur, value } }) => (
                  <TextField
                    label="Work Email"
                    placeholder="technician@plant.com"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoComplete="email"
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
                    label="Password"
                    placeholder="Enter password"
                    isPassword
                    autoCapitalize="none"
                    onBlur={onBlur}
                    onChangeText={onChange}
                    value={value}
                    error={errors.password?.message}
                  />
                )}
              />

              <Button
                title="SIGN IN"
                variant="primary"
                size="lg"
                onPress={() => handleSubmit(onSubmit)()}
                isLoading={isSubmitting}
                rightIcon={<Text style={styles.buttonArrow}>→</Text>}
                style={styles.submitButton}
              />
            </View>

            {/* Help / Password Notice */}
            <View style={styles.helpBox}>
              <Text style={styles.helpText}>
                Need access or a password reset? Contact your plant supervisor or administrator.
              </Text>
            </View>
          </View>

          {/* Footer matching web frontend */}
          <View style={styles.footer}>
            <CmtiLogo />
            <Text style={styles.copyright}>&copy; {year} CMTI</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Smooth Industrial Authenticating Overlay */}
      {isSubmitting && (
        <Modal transparent animationType="fade" visible={isSubmitting}>
          <View style={styles.loadingOverlay}>
            <View style={styles.loadingCard}>
              <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
                <Image
                  source={require('../../assets/branding/maintops-logo-2.png')}
                  style={styles.modalLogo}
                />
              </Animated.View>
              <Text style={styles.loadingTitle}>AUTHENTICATING</Text>
              <Text style={styles.loadingSubtitle}>
                Verifying plant credentials &amp; workstation role...
              </Text>
              <ActivityIndicator
                size="small"
                color="#2563eb"
                style={{ marginTop: 16 }}
              />
            </View>
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#ffffff', // Clean unified background
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingTop: 32,
    paddingBottom: 24,
  },
  contentWrapper: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
  },
  brandContainer: {
    marginBottom: 32,
  },
  headerTitles: {
    marginBottom: 24,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.6,
  },
  subtitle: {
    fontSize: 14,
    color: '#64748b',
    marginTop: 6,
    lineHeight: 20,
  },
  alertCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 8,
    padding: 12,
    marginBottom: 20,
    gap: 10,
  },
  alertDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#dc2626',
    marginTop: 4,
  },
  alertTextWrap: {
    flex: 1,
  },
  alertTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#991b1b',
    marginBottom: 2,
  },
  alertMessage: {
    fontSize: 12,
    color: '#b91c1c',
    lineHeight: 16,
  },
  form: {
    width: '100%',
  },
  submitButton: {
    marginTop: 8,
    height: 48,
    borderRadius: 8,
  },
  buttonArrow: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  helpBox: {
    marginTop: 24,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  helpText: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 18,
  },
  footer: {
    marginTop: 40,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
  },
  copyright: {
    fontSize: 11,
    color: '#94a3b8',
  },
  loadingOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)', // Sleek blurred dark backdrop
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  loadingCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    paddingVertical: 28,
    paddingHorizontal: 24,
    alignItems: 'center',
    width: '100%',
    maxWidth: 320,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.1,
    shadowRadius: 20,
    elevation: 8,
  },
  modalLogo: {
    width: 52,
    height: 52,
    resizeMode: 'contain',
    marginBottom: 16,
  },
  loadingTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#2563eb',
    letterSpacing: 1.2,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginBottom: 6,
  },
  loadingSubtitle: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 18,
  },
});

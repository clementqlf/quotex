import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, ArrowRight, Lock, Mail } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import { useAuth } from '@/src/app/providers/AuthContext';
import {
  Alert,
  Dimensions,
  StyleSheet,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  TouchableWithoutFeedback,
  Animated,
  View
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/src/app/providers/ThemeContext';
import { authService } from '@/src/entities/user/api/AuthService';
import { isValidShareToken } from '@/src/shared/lib/shareDeepLink';
import { AppText, Button, IconButton, Input, Divider, Link, QuotexLogo } from '@/src/shared/ui';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import Svg, { Path } from 'react-native-svg';

const GoogleIcon = ({ size = 20 }: { size?: number }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      fill="#4285F4"
    />
    <Path
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      fill="#34A853"
    />
    <Path
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      fill="#FBBC05"
    />
    <Path
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      fill="#EA4335"
    />
  </Svg>
);

const AppleIcon = ({ size = 20, color = '#FFFFFF' }: { size?: number; color?: string }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
    <Path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
  </Svg>
);

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export default function LoginScreen() {
  const router = useRouter();
  const { colors, tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const { login } = useAuth();
  const params = useLocalSearchParams();
  const sharedTokenParam = Array.isArray(params.sharedToken) ? params.sharedToken[0] : params.sharedToken;
  const sharedToken = isValidShareToken(sharedTokenParam) ? sharedTokenParam : null;
  const styles = useMemo(() => createStyles(colors, tokens), [colors, tokens]);

  const [step, setStep] = useState<'email' | 'password'>('email');
  const [anim] = useState(() => new Animated.Value(0));
  const [slideAnim] = useState(() => new Animated.Value(600));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  React.useEffect(() => {
    GoogleSignin.configure({
      webClientId: '635592710276-llrsahmdofdbrbsc8kutih96brandjad.apps.googleusercontent.com',
      iosClientId: '635592710276-ejpo7l1bi3jkv6oh1hpd24clnudds1co.apps.googleusercontent.com',
      offlineAccess: true,
    });
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      Animated.spring(slideAnim, {
        toValue: 0,
        tension: 50,
        friction: 8,
        useNativeDriver: true,
      }).start();
    }, [slideAnim])
  );

  const handleContinue = async () => {
    if (!email) {
      Alert.alert('Erreur', 'Veuillez entrer votre email');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      Alert.alert('Erreur', 'Veuillez entrer un email valide');
      return;
    }

    setIsLoading(true);
    try {
      const exists = await authService.checkEmailExists(email);

      if (exists) {
        Animated.timing(slideAnim, {
          toValue: 600,
          duration: 200,
          useNativeDriver: true,
        }).start(() => {
          setStep('password');
          anim.setValue(1);
          Animated.spring(slideAnim, {
            toValue: 0,
            tension: 50,
            friction: 8,
            useNativeDriver: true,
          }).start();
        });
      } else {
        Animated.timing(slideAnim, {
          toValue: 600,
          duration: 200,
          useNativeDriver: true,
        }).start(() => {
          router.push({
            pathname: '/register-details',
            params: { email, ...(sharedToken ? { sharedToken } : {}) }
          });
        });
      }
    } catch (error: any) {
      console.error('Check email error:', error);
      Alert.alert('Erreur', 'Impossible de contacter le serveur. Veuillez vérifier votre connexion.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogin = async () => {
    if (!password) {
      Alert.alert('Erreur', 'Veuillez entrer votre mot de passe');
      return;
    }

    setIsLoading(true);
    try {
      await login(email, password);
    } catch (error: any) {
      Alert.alert('Erreur de connexion', error.message || 'Identifiants incorrects');
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email) {
      Alert.alert('Erreur', 'Veuillez entrer votre email');
      return;
    }
    
    try {
      await authService.resetPassword(email);
      Alert.alert('Succès', 'Un email de réinitialisation a été envoyé.');
    } catch (error: any) {
      Alert.alert('Erreur', error.message || "Impossible d'envoyer l'email de réinitialisation");
    }
  };

  const handleBack = () => {
    Animated.timing(slideAnim, {
      toValue: 600,
      duration: 200,
      useNativeDriver: true,
    }).start(() => {
      setStep('email');
      anim.setValue(0);
      Animated.spring(slideAnim, {
        toValue: 0,
        tension: 50,
        friction: 8,
        useNativeDriver: true,
      }).start();
    });
  };

  const handleSocialLogin = async (platform: 'google' | 'apple') => {
    setIsLoading(true);
    try {
      if (platform === 'google') {
        await authService.signInWithGoogleNative();
      } else {
        await authService.signInWithAppleNative();
      }
    } catch (error: any) {
      if (error.code !== 'ERR_CANCELED' && error.code !== 'ERR_REQUEST_CANCELED') {
        console.error(`${platform} login error:`, error);
        Alert.alert('Erreur', `La connexion avec ${platform} a échoué.`);
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.container, { backgroundColor: colors.background }]}
      >
        <Animated.View style={[
          styles.topArea, 
          {
            height: anim.interpolate({
              inputRange: [0, 1],
              outputRange: [220 + insets.top, 56 + insets.top]
            }),
            paddingTop: insets.top,
          }
        ]}>
          {step === 'password' ? (
            <IconButton
              variant="ghost"
              size="sm"
              icon={<ArrowLeft size={24} color={colors.text} />}
              onPress={handleBack}
              style={styles.backButton}
            />
          ) : (
            <View style={styles.header}>
              <QuotexLogo width={SCREEN_WIDTH * 1.2} height={SCREEN_WIDTH * 1.2 * (150 / 400)} />
            </View>
          )}
        </Animated.View>

        <Animated.View style={[
          styles.modalContainer, 
          { 
            backgroundColor: colors.surface,
            paddingBottom: Math.max(insets.bottom, 24) + 16,
            transform: [{ translateY: slideAnim }],
          }
        ]}>
          <View style={styles.form}>
            {step === 'email' ? (
              <>
                <Input
                  leftIcon={<Mail size={20} color={colors.textTertiary} />}
                  placeholder="Email"
                  testID="login-email-input-1"
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  returnKeyType="next"
                  onSubmitEditing={handleContinue}
                  autoCorrect={false}
                  spellCheck={false}
                  containerStyle={styles.inputContainer}
                />

                <Button
                  title="Continuer"
                  testID="login-continue-button"
                  rightIcon={<ArrowRight size={20} color={colors.buttonText} />}
                  isLoading={isLoading}
                  disabled={isLoading}
                  onPress={handleContinue}
                  style={styles.loginButton}
                />

                <Divider text="ou" spacing="md" style={styles.dividerContainer} />

                <Button
                  title="Continuer avec Google"
                  variant="social"
                  leftIcon={<GoogleIcon size={20} />}
                  onPress={() => handleSocialLogin('google')}
                  style={styles.socialButton}
                />

                <Button
                  title="Continuer avec Apple"
                  variant="social"
                  leftIcon={<AppleIcon size={20} color={colors.text} />}
                  onPress={() => handleSocialLogin('apple')}
                  style={styles.socialButton}
                />
              </>
            ) : (
              <>
                <View style={styles.passwordHeader}>
                  <AppText variant="h1" weight="bold" style={{ marginBottom: 8 }}>
                    Ravi de vous revoir !
                  </AppText>
                  <AppText variant="body" color="secondary">
                    Renseignez votre mot de passe pour continuer.
                  </AppText>
                </View>

                <Input
                  leftIcon={<Mail size={20} color={colors.textTertiary} />}
                  value={email}
                  editable={false}
                  containerStyle={styles.inputContainer}
                  inputContainerStyle={{ opacity: 0.6 }}
                />

                <Input
                  leftIcon={<Lock size={20} color={colors.textTertiary} />}
                  placeholder="Mot de passe"
                  testID="login-password-input-1"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  onSubmitEditing={handleLogin}
                  containerStyle={styles.inputContainer}
                />

                <Link
                  text="Mot de passe oublié ?"
                  onPress={handleForgotPassword}
                  style={styles.forgotPasswordContainer}
                  testID="forgot-password-link"
                  accessibilityLabel="Mot de passe oublié"
                />

                <Button
                  title="Se connecter"
                  testID="login-submit-button-1"
                  rightIcon={<ArrowRight size={20} color={colors.buttonText} />}
                  isLoading={isLoading}
                  disabled={isLoading}
                  onPress={handleLogin}
                  style={styles.loginButton}
                />
              </>
            )}
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </TouchableWithoutFeedback>
  );
}

const createStyles = (colors: any, tokens: any) => StyleSheet.create({
  container: {
    flex: 1,
  },
  topArea: {
    justifyContent: 'center',
    width: '100%',
  },
  backButton: {
    padding: tokens.spacing.sm,
    marginLeft: tokens.spacing.md,
    alignSelf: 'flex-start',
    width: tokens.sizes.md,
    height: tokens.sizes.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  passwordHeader: {
    marginBottom: tokens.spacing.lg,
  },
  forgotPasswordContainer: {
    alignSelf: 'flex-end',
    marginBottom: tokens.spacing.sm,
  },
  modalContainer: {
    flex: 1,
    borderTopLeftRadius: tokens.radii.xl,
    borderTopRightRadius: tokens.radii.xl,
    paddingHorizontal: tokens.spacing.lg,
    paddingTop: tokens.spacing.xl,
    borderTopWidth: 1,
    borderColor: tokens.colors?.border || 'rgba(0,0,0,0.05)',
  },
  form: {
    gap: tokens.spacing.md,
  },
  inputContainer: {
    marginBottom: 0,
  },
  loginButton: {
    marginTop: tokens.spacing.sm,
  },
  dividerContainer: {
    marginVertical: tokens.spacing.md,
  },
  socialButton: {
    height: tokens.sizes.xl,
    borderRadius: tokens.radii.lg,
  },
});

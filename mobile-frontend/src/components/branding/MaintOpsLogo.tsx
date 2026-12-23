import React from 'react';
import { Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useAppTheme } from '../../constants/theme';

interface MaintOpsLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showDescriptor?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const MaintOpsLogo: React.FC<MaintOpsLogoProps> = ({
  size = 'md',
  showDescriptor = true,
  style,
}) => {
  const theme = useAppTheme();
  const iconSize = size === 'sm' ? 32 : size === 'lg' ? 56 : 42;
  const textSize = size === 'sm' ? 18 : size === 'lg' ? 28 : 22;

  return (
    <View style={[styles.container, style]}>
      <Image
        source={require('../../../assets/branding/maintops-logo-2.png')}
        style={{ width: iconSize, height: iconSize, resizeMode: 'contain' }}
      />
      <View style={styles.textWrap}>
        <View style={styles.brandRow}>
          <Text style={[styles.brandMaint, { fontSize: textSize, color: theme.colors.textPrimary }]}>
            Maint
          </Text>
          <Text style={[styles.brandOps, { fontSize: textSize, color: theme.colors.primary }]}>
            Ops
          </Text>
        </View>
        {showDescriptor && (
          <Text style={[styles.descriptor, { color: theme.colors.textMuted }]}>
            INDUSTRIAL OPERATIONS PLATFORM
          </Text>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  textWrap: {
    justifyContent: 'center',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  brandMaint: {
    fontWeight: '800',
    color: '#2563eb', // Primary Blue
    letterSpacing: -0.5,
  },
  brandOps: {
    fontWeight: '800',
    color: '#0f172a', // Deep Slate
    letterSpacing: -0.5,
  },
  descriptor: {
    fontSize: 9,
    fontWeight: '700',
    color: '#64748b',
    letterSpacing: 0.8,
    marginTop: 2,
  },
});

import React from 'react';
import { Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

interface CmtiLogoProps {
  style?: StyleProp<ViewStyle>;
}

export const CmtiLogo: React.FC<CmtiLogoProps> = ({ style }) => {
  return (
    <View style={[styles.container, style]}>
      <Text style={styles.leadText}>Developed & Managed by</Text>
      <Image
        source={require('../../../assets/branding/cmti-logo-blue.png')}
        style={styles.logoImage}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  leadText: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '500',
  },
  logoImage: {
    width: 65,
    height: 22,
    resizeMode: 'contain',
  },
});

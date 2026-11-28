import React from 'react';
import { StyleSheet, View } from 'react-native';

export type IconName =
  | 'clipboard'
  | 'alert'
  | 'qr'
  | 'users'
  | 'user'
  | 'wrench'
  | 'chevronRight'
  | 'chevronLeft';

interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
}

/**
 * Geometric Vector Icon Component (No Emojis).
 * Renders crisp, scalable industrial icons with standard React Native primitives.
 */
export const Icon: React.FC<IconProps> = ({
  name,
  size = 24,
  color = '#2563EB',
}) => {
  switch (name) {
    case 'clipboard':
      return (
        <View
          style={[
            styles.clipboardBody,
            { width: size, height: size * 1.15, borderColor: color },
          ]}
        >
          <View
            style={[
              styles.clipboardClip,
              { width: size * 0.45, height: size * 0.22, backgroundColor: color },
            ]}
          />
          <View
            style={[
              styles.clipboardLine,
              { width: size * 0.55, height: 2, backgroundColor: color, marginTop: size * 0.35 },
            ]}
          />
          <View
            style={[
              styles.clipboardLine,
              { width: size * 0.55, height: 2, backgroundColor: color, marginTop: 3 },
            ]}
          />
        </View>
      );

    case 'alert':
      return (
        <View
          style={[
            styles.alertCircle,
            {
              width: size,
              height: size,
              borderColor: color,
              borderRadius: size / 2,
            },
          ]}
        >
          <View
            style={[
              styles.alertBar,
              { height: size * 0.4, width: 2.5, backgroundColor: color },
            ]}
          />
          <View
            style={[
              styles.alertDot,
              {
                width: 2.5,
                height: 2.5,
                borderRadius: 1.5,
                backgroundColor: color,
                marginTop: 2,
              },
            ]}
          />
        </View>
      );

    case 'qr':
      return (
        <View
          style={[
            styles.qrContainer,
            { width: size, height: size, borderColor: color },
          ]}
        >
          <View
            style={[
              styles.qrCorner,
              {
                width: size * 0.35,
                height: size * 0.35,
                borderColor: color,
                top: 2,
                left: 2,
              },
            ]}
          />
          <View
            style={[
              styles.qrCorner,
              {
                width: size * 0.35,
                height: size * 0.35,
                borderColor: color,
                top: 2,
                right: 2,
              },
            ]}
          />
          <View
            style={[
              styles.qrCorner,
              {
                width: size * 0.35,
                height: size * 0.35,
                borderColor: color,
                bottom: 2,
                left: 2,
              },
            ]}
          />
          <View
            style={[
              styles.qrCenterDot,
              { width: 3, height: 3, backgroundColor: color },
            ]}
          />
        </View>
      );

    case 'users':
      return (
        <View style={[styles.usersWrap, { width: size, height: size }]}>
          {/* Main User */}
          <View
            style={[
              styles.userHead,
              {
                width: size * 0.4,
                height: size * 0.4,
                borderRadius: size * 0.2,
                borderColor: color,
                left: size * 0.3,
                top: 2,
              },
            ]}
          />
          <View
            style={[
              styles.userBody,
              {
                width: size * 0.65,
                height: size * 0.35,
                borderColor: color,
                bottom: 2,
                left: size * 0.18,
              },
            ]}
          />
        </View>
      );

    case 'user':
      return (
        <View style={[styles.userWrap, { width: size, height: size }]}>
          <View
            style={[
              styles.userHead,
              {
                width: size * 0.45,
                height: size * 0.45,
                borderRadius: size * 0.23,
                borderColor: color,
                top: 2,
                alignSelf: 'center',
              },
            ]}
          />
          <View
            style={[
              styles.userBody,
              {
                width: size * 0.75,
                height: size * 0.38,
                borderColor: color,
                bottom: 2,
                alignSelf: 'center',
              },
            ]}
          />
        </View>
      );

    case 'wrench':
      return (
        <View
          style={[
            styles.wrenchContainer,
            { width: size, height: size, borderColor: color },
          ]}
        >
          <View
            style={[
              styles.wrenchJaw,
              { width: size * 0.6, height: size * 0.4, borderColor: color },
            ]}
          />
          <View
            style={[
              styles.wrenchHandle,
              { width: 3, height: size * 0.55, backgroundColor: color },
            ]}
          />
        </View>
      );

    case 'chevronRight':
      return (
        <View style={[styles.chevronWrap, { width: size, height: size }]}>
          <View
            style={[
              styles.chevronArm,
              {
                width: size * 0.4,
                height: 2.5,
                backgroundColor: color,
                transform: [{ rotate: '45deg' }, { translateY: -size * 0.12 }],
              },
            ]}
          />
          <View
            style={[
              styles.chevronArm,
              {
                width: size * 0.4,
                height: 2.5,
                backgroundColor: color,
                transform: [{ rotate: '-45deg' }, { translateY: size * 0.12 }],
              },
            ]}
          />
        </View>
      );

    case 'chevronLeft':
      return (
        <View style={[styles.chevronWrap, { width: size, height: size }]}>
          <View
            style={[
              styles.chevronArm,
              {
                width: size * 0.4,
                height: 2.5,
                backgroundColor: color,
                transform: [{ rotate: '-45deg' }, { translateY: -size * 0.12 }],
              },
            ]}
          />
          <View
            style={[
              styles.chevronArm,
              {
                width: size * 0.4,
                height: 2.5,
                backgroundColor: color,
                transform: [{ rotate: '45deg' }, { translateY: size * 0.12 }],
              },
            ]}
          />
        </View>
      );

    default:
      return null;
  }
};

const styles = StyleSheet.create({
  clipboardBody: {
    borderWidth: 2,
    borderRadius: 4,
    alignItems: 'center',
    position: 'relative',
  },
  clipboardClip: {
    position: 'absolute',
    top: -4,
    borderRadius: 2,
  },
  clipboardLine: {
    borderRadius: 1,
  },
  alertCircle: {
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertBar: {
    borderRadius: 1,
  },
  alertDot: {},
  qrContainer: {
    borderWidth: 1.5,
    borderRadius: 3,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrCorner: {
    position: 'absolute',
    borderWidth: 1.5,
    borderRadius: 1,
  },
  qrCenterDot: {
    borderRadius: 1,
  },
  usersWrap: {
    position: 'relative',
  },
  userWrap: {
    position: 'relative',
  },
  userHead: {
    position: 'absolute',
    borderWidth: 2,
  },
  userBody: {
    position: 'absolute',
    borderWidth: 2,
    borderBottomWidth: 0,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
  },
  wrenchContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  wrenchJaw: {
    borderWidth: 2,
    borderBottomWidth: 0,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
  },
  wrenchHandle: {
    borderRadius: 1,
  },
  chevronWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevronArm: {
    borderRadius: 1,
  },
});


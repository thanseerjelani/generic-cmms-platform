import React from 'react';
import { StyleSheet, View } from 'react-native';

export type IconName =
  | 'clipboard'
  | 'alert'
  | 'users'
  | 'play'
  | 'check'
  | 'search'
  | 'mail'
  | 'lock'
  | 'chevronRight'
  | 'chevronLeft'
  | 'box'
  | 'calendar'
  | 'file'
  | 'menu';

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

    case 'play':
      return (
        <View style={[styles.playWrap, { width: size, height: size }]}>
          <View
            style={{
              width: 0,
              height: 0,
              marginLeft: 2,
              borderTopWidth: size * 0.34,
              borderBottomWidth: size * 0.34,
              borderLeftWidth: size * 0.56,
              borderTopColor: 'transparent',
              borderBottomColor: 'transparent',
              borderLeftColor: color,
            }}
          />
        </View>
      );

    case 'check':
      return (
        <View
          style={[
            styles.checkCircle,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              borderColor: color,
            },
          ]}
        >
          <View
            style={{
              width: size * 0.45,
              height: size * 0.25,
              borderLeftWidth: 2,
              borderBottomWidth: 2,
              borderColor: color,
              transform: [{ rotate: '-45deg' }, { translateY: -1 }],
            }}
          />
        </View>
      );

    case 'search':
      return (
        <View style={[styles.searchWrap, { width: size, height: size }]}>
          <View
            style={{
              width: size * 0.64,
              height: size * 0.64,
              borderRadius: size * 0.32,
              borderWidth: 2,
              borderColor: color,
              position: 'absolute',
              top: 1,
              left: 1,
            }}
          />
          <View
            style={{
              width: size * 0.36,
              height: 2,
              borderRadius: 1,
              backgroundColor: color,
              position: 'absolute',
              bottom: 3,
              right: 1,
              transform: [{ rotate: '45deg' }],
            }}
          />
        </View>
      );

    case 'mail':
      return (
        <View
          style={[
            styles.mailWrap,
            { width: size, height: size, justifyContent: 'center', alignItems: 'center' },
          ]}
        >
          <View
            style={[
              styles.mailBox,
              { width: size * 0.92, height: size * 0.68, borderColor: color },
            ]}
          >
            <View
              style={{
                position: 'absolute',
                top: 2,
                left: 1,
                width: size * 0.52,
                height: 1.8,
                backgroundColor: color,
                transform: [{ rotate: '32deg' }],
              }}
            />
            <View
              style={{
                position: 'absolute',
                top: 2,
                right: 1,
                width: size * 0.52,
                height: 1.8,
                backgroundColor: color,
                transform: [{ rotate: '-32deg' }],
              }}
            />
          </View>
        </View>
      );

    case 'lock':
      return (
        <View
          style={[
            styles.lockWrap,
            { width: size, height: size, alignItems: 'center', justifyContent: 'center' },
          ]}
        >
          <View
            style={{
              width: size * 0.52,
              height: size * 0.34,
              borderWidth: 1.8,
              borderBottomWidth: 0,
              borderColor: color,
              borderTopLeftRadius: size * 0.26,
              borderTopRightRadius: size * 0.26,
            }}
          />
          <View
            style={{
              width: size * 0.74,
              height: size * 0.5,
              borderWidth: 1.8,
              borderColor: color,
              borderRadius: 3,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View
              style={{
                width: 3,
                height: 4,
                borderRadius: 1.5,
                backgroundColor: color,
              }}
            />
          </View>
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

    case 'box':
      return (
        <View
          style={{
            width: size,
            height: size,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: size * 0.78,
              height: size * 0.24,
              borderWidth: 1.8,
              borderColor: color,
              borderTopLeftRadius: 3,
              borderTopRightRadius: 3,
              borderBottomWidth: 0,
            }}
          />
          <View
            style={{
              width: size * 0.78,
              height: size * 0.5,
              borderWidth: 1.8,
              borderColor: color,
              borderBottomLeftRadius: 3,
              borderBottomRightRadius: 3,
              alignItems: 'center',
              paddingTop: size * 0.12,
            }}
          >
            <View
              style={{
                width: size * 0.28,
                height: 2,
                borderRadius: 1,
                backgroundColor: color,
              }}
            />
          </View>
        </View>
      );

    case 'calendar':
      return (
        <View
          style={{
            width: size,
            height: size,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: size * 0.8,
              height: size * 0.74,
              borderWidth: 1.8,
              borderColor: color,
              borderRadius: 4,
              overflow: 'hidden',
              alignItems: 'center',
            }}
          >
            <View
              style={{
                width: '100%',
                height: size * 0.2,
                borderBottomWidth: 1.5,
                borderBottomColor: color,
              }}
            />
            <View
              style={{
                flexDirection: 'row',
                gap: size * 0.12,
                marginTop: size * 0.12,
              }}
            >
              <View style={{ width: 2.5, height: 2.5, borderRadius: 1.5, backgroundColor: color }} />
              <View style={{ width: 2.5, height: 2.5, borderRadius: 1.5, backgroundColor: color }} />
            </View>
          </View>
        </View>
      );

    case 'file':
      return (
        <View
          style={{
            width: size,
            height: size,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: size * 0.68,
              height: size * 0.82,
              borderWidth: 1.8,
              borderColor: color,
              borderRadius: 3,
              paddingHorizontal: size * 0.11,
              justifyContent: 'center',
              gap: size * 0.11,
            }}
          >
            <View style={{ width: '100%', height: 1.6, borderRadius: 1, backgroundColor: color }} />
            <View style={{ width: '100%', height: 1.6, borderRadius: 1, backgroundColor: color }} />
            <View style={{ width: '65%', height: 1.6, borderRadius: 1, backgroundColor: color }} />
          </View>
        </View>
      );

    case 'menu':
      return (
        <View
          style={{
            width: size,
            height: size,
            alignItems: 'center',
            justifyContent: 'center',
            gap: size * 0.17,
          }}
        >
          <View style={{ width: size * 0.78, height: 2, borderRadius: 1, backgroundColor: color }} />
          <View style={{ width: size * 0.78, height: 2, borderRadius: 1, backgroundColor: color }} />
          <View style={{ width: size * 0.78, height: 2, borderRadius: 1, backgroundColor: color }} />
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
  usersWrap: {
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
  chevronWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevronArm: {
    borderRadius: 1,
  },
  playWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkCircle: {
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchWrap: {
    position: 'relative',
  },
  mailWrap: {
    position: 'relative',
  },
  mailBox: {
    borderWidth: 1.8,
    borderRadius: 3,
    overflow: 'hidden',
    position: 'relative',
  },
  lockWrap: {
    position: 'relative',
  },
});


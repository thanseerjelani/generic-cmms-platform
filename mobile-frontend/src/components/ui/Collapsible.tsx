import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';

import { THEME } from '../../constants/theme';
import { Icon } from './Icon';

interface CollapsibleProps {
  isOpen: boolean;
  children: ReactNode;
  durationMs?: number;
}

export function Collapsible({ isOpen, children, durationMs = 240 }: CollapsibleProps) {
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isAnimating, setIsAnimating] = useState(false);
  const [targetHeight, setTargetHeight] = useState(0);

  const anim = useRef(new Animated.Value(isOpen ? 1 : 0)).current;
  const measuredHeightRef = useRef(0);
  const waitingMeasureRef = useRef(false);
  const isFirstRenderRef = useRef(true);
  const activeAnimRef = useRef<Animated.CompositeAnimation | null>(null);

  const startTiming = (toValue: number, onComplete?: () => void) => {
    activeAnimRef.current?.stop();
    const timing = Animated.timing(anim, {
      toValue,
      duration: durationMs,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    activeAnimRef.current = timing;
    timing.start(({ finished }) => {
      if (finished) {
        onComplete?.();
      }
    });
  };

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }

    if (isOpen) {
      setShouldRender(true);
      setIsAnimating(true);

      if (measuredHeightRef.current > 0) {
        setTargetHeight(measuredHeightRef.current);
        waitingMeasureRef.current = false;
        anim.setValue(0);
        startTiming(1, () => {
          setIsAnimating(false);
        });
      } else {
        waitingMeasureRef.current = true;
        anim.setValue(0);
      }
    } else {
      waitingMeasureRef.current = false;
      const currentH = measuredHeightRef.current;
      if (currentH <= 0) {
        setShouldRender(false);
        setIsAnimating(false);
        anim.setValue(0);
        return;
      }

      setTargetHeight(currentH);
      setIsAnimating(true);
      anim.setValue(1);
      startTiming(0, () => {
        measuredHeightRef.current = 0;
        setIsAnimating(false);
        setShouldRender(false);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    return () => {
      activeAnimRef.current?.stop();
    };
  }, []);

  if (!shouldRender) {
    return null;
  }

  const animatedHeight = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, Math.max(1, targetHeight)],
  });

  return (
    <Animated.View
      style={
        isAnimating
          ? {
              height: animatedHeight,
              opacity: anim,
              overflow: 'hidden',
            }
          : undefined
      }
    >
      <View
        style={isAnimating ? styles.measuringLayer : undefined}
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h > 0) {
            measuredHeightRef.current = h;
            if (isOpen && waitingMeasureRef.current) {
              waitingMeasureRef.current = false;
              setTargetHeight(h);
              anim.setValue(0);
              startTiming(1, () => {
                setIsAnimating(false);
              });
            }
          }
        }}
      >
        {children}
      </View>
    </Animated.View>
  );
}

interface AnimatedChevronProps {
  isOpen: boolean;
  size?: number;
  color?: string;
}

export function AnimatedChevron({
  isOpen,
  size = 16,
  color = THEME.colors.textSecondary,
}: AnimatedChevronProps) {
  const rotateAnim = useRef(new Animated.Value(isOpen ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(rotateAnim, {
      toValue: isOpen ? 1 : 0,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [isOpen, rotateAnim]);

  const rotate = rotateAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '90deg'],
  });

  return (
    <Animated.View style={{ transform: [{ rotate }] }}>
      <Icon name="chevronRight" size={size} color={color} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  measuringLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
});

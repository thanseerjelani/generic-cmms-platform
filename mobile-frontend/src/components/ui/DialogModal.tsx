import type { ReactNode } from 'react';
import {
  Modal,
  StyleSheet,
  TouchableOpacity,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { THEME, useAppTheme } from '../../constants/theme';

interface DialogModalProps {
  visible: boolean;
  onClose: () => void;
  disableBackdropClose?: boolean;
  cardStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
}

export function DialogModal({
  visible,
  onClose,
  disableBackdropClose = false,
  cardStyle,
  children,
}: DialogModalProps) {
  const theme = useAppTheme();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!disableBackdropClose) onClose();
      }}
    >
      <TouchableOpacity
        activeOpacity={1}
        onPress={() => {
          if (!disableBackdropClose) onClose();
        }}
        style={styles.backdrop}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={(e) => e.stopPropagation()}
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.card,
              borderColor: theme.colors.cardBorder,
            },
            cardStyle,
          ]}
        >
          {children}
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    padding: THEME.spacing.lg,
  },
  card: {
    backgroundColor: THEME.colors.card,
    borderRadius: THEME.borderRadius.xl,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    padding: THEME.spacing.xl,
    ...THEME.shadows.card,
  },
});

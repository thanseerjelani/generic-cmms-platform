import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../../../components/ui/Button';
import { THEME } from '../../../constants/theme';

interface CameraEvidenceModalProps {
  visible: boolean;
  checkpointTitle: string;
  isUploading: boolean;
  onClose: () => void;
  onConfirmPhoto: (photo: { uri: string; fileName: string; mimeType: string }) => Promise<void>;
}

export const CameraEvidenceModal: React.FC<CameraEvidenceModalProps> = ({
  visible,
  checkpointTitle,
  isUploading,
  onClose,
  onConfirmPhoto,
}) => {
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraReady, setCameraReady] = useState(false);
  const [capturedUri, setCapturedUri] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleClose = () => {
    setCapturedUri(null);
    setErrorMsg(null);
    onClose();
  };

  const handleTakePhoto = async () => {
    if (!cameraRef.current || !cameraReady || capturing) return;
    setErrorMsg(null);
    try {
      setCapturing(true);
      const pic = await cameraRef.current.takePictureAsync({ quality: 0.75 });
      if (pic?.uri) {
        setCapturedUri(pic.uri);
      } else {
        setErrorMsg('Could not capture photo. Please try again.');
      }
    } catch {
      setErrorMsg('Camera capture failed. Please try again.');
    } finally {
      setCapturing(false);
    }
  };

  const handleConfirm = async () => {
    if (!capturedUri || isUploading) return;
    setErrorMsg(null);
    const stamp = Date.now();
    await onConfirmPhoto({
      uri: capturedUri,
      fileName: `evidence_${stamp}.jpg`,
      mimeType: 'image/jpeg',
    });
    setCapturedUri(null);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleClose}>
      <SafeAreaView style={styles.container}>
        <View style={styles.topBar}>
          <View style={styles.topTitleCol}>
            <Text style={styles.topLabel}>CAPTURE EVIDENCE</Text>
            <Text style={styles.topTitle} numberOfLines={1}>
              {checkpointTitle}
            </Text>
          </View>
          <TouchableOpacity onPress={handleClose} style={styles.closeBtn}>
            <Text style={styles.closeBtnText}>Cancel</Text>
          </TouchableOpacity>
        </View>

        {!permission ? (
          <View style={styles.centerState}>
            <ActivityIndicator size="small" color={THEME.colors.primaryText} />
            <Text style={styles.centerText}>Checking camera permission...</Text>
          </View>
        ) : !permission.granted ? (
          <View style={styles.centerState}>
            <Text style={styles.permissionTitle}>Camera Access Needed</Text>
            <Text style={styles.centerText}>
              Allow camera access so you can attach maintenance photo proof to this checkpoint.
            </Text>
            <Button
              title="Allow Camera"
              variant="primary"
              size="md"
              onPress={() => void requestPermission()}
            />
          </View>
        ) : capturedUri ? (
          <View style={styles.previewWrap}>
            <Image source={{ uri: capturedUri }} style={styles.previewImage} resizeMode="contain" />
            {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
            <View style={styles.previewActions}>
              <Button
                title="Retake"
                variant="secondary"
                size="md"
                disabled={isUploading}
                onPress={() => setCapturedUri(null)}
                style={styles.actionHalf}
              />
              <Button
                title={isUploading ? 'Uploading...' : 'Use & Upload'}
                variant="primary"
                size="md"
                isLoading={isUploading}
                onPress={() => void handleConfirm()}
                style={styles.actionHalf}
              />
            </View>
          </View>
        ) : (
          <View style={styles.cameraWrap}>
            <CameraView
              ref={cameraRef}
              style={styles.camera}
              facing="back"
              onCameraReady={() => setCameraReady(true)}
            />
            {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
            <View style={styles.shutterBar}>
              <TouchableOpacity
                activeOpacity={0.8}
                disabled={!cameraReady || capturing}
                onPress={() => void handleTakePhoto()}
                style={[styles.shutterOuter, (!cameraReady || capturing) && styles.disabledShutter]}
                accessibilityRole="button"
                accessibilityLabel="Take photo"
              >
                <View style={styles.shutterInner} />
              </TouchableOpacity>
            </View>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: THEME.spacing.lg,
    paddingVertical: THEME.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.12)',
    gap: THEME.spacing.md,
  },
  topTitleCol: {
    flex: 1,
  },
  topLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#94A3B8',
    letterSpacing: 0.6,
  },
  topTitle: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '700',
    color: '#FFFFFF',
    marginTop: 2,
  },
  closeBtn: {
    minHeight: 40,
    paddingHorizontal: THEME.spacing.md,
    justifyContent: 'center',
  },
  closeBtnText: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '700',
    color: '#93C5FD',
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: THEME.spacing.xxl,
    gap: THEME.spacing.md,
  },
  permissionTitle: {
    fontSize: THEME.fontSize.lg,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  centerText: {
    fontSize: THEME.fontSize.sm,
    color: '#CBD5E1',
    textAlign: 'center',
    lineHeight: 20,
  },
  cameraWrap: {
    flex: 1,
    justifyContent: 'space-between',
  },
  camera: {
    flex: 1,
  },
  shutterBar: {
    paddingVertical: THEME.spacing.xl,
    alignItems: 'center',
    backgroundColor: '#0F172A',
  },
  shutterOuter: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#FFFFFF',
  },
  disabledShutter: {
    opacity: 0.45,
  },
  previewWrap: {
    flex: 1,
    justifyContent: 'space-between',
    padding: THEME.spacing.lg,
    gap: THEME.spacing.md,
  },
  previewImage: {
    flex: 1,
    borderRadius: THEME.borderRadius.lg,
    backgroundColor: '#020617',
  },
  previewActions: {
    flexDirection: 'row',
    gap: THEME.spacing.md,
  },
  actionHalf: {
    flex: 1,
  },
  errorText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: '#FCA5A5',
    textAlign: 'center',
    paddingHorizontal: THEME.spacing.md,
  },
});

import { useEffect, useState } from 'react';
import {
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { DialogModal } from '../../../components/ui/DialogModal';
import { Icon } from '../../../components/ui/Icon';
import { TextField } from '../../../components/ui/TextField';
import { THEME } from '../../../constants/theme';
import { CameraEvidenceModal } from '../../work-orders/components/CameraEvidenceModal';
import type {
  MaterialListItem,
  PhotoAttachmentInput,
  StockRequest,
} from '../types/inventory.types';
import {
  asQuantityNumber,
  formatQuantity,
  getMaterialTypeBadge,
  getStockStatusBadge,
  ISSUE_CATEGORIES,
  type IssueCategoryOption,
} from '../utils/inventoryStatus';

interface StockRequestModalProps {
  visible: boolean;
  material: MaterialListItem | null;
  isSubmitting: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onSubmit: (payload: {
    material_id: string;
    quantity: number;
    purpose_of_use?: string | null;
  }) => Promise<void>;
}

export function StockRequestModal({
  visible,
  material,
  isSubmitting,
  errorMessage,
  onClose,
  onSubmit,
}: StockRequestModalProps) {
  const [quantityText, setQuantityText] = useState('1');
  const [purpose, setPurpose] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setQuantityText('1');
      setPurpose('');
      setLocalError(null);
    }
  }, [visible, material?.id]);

  if (!material) return null;

  const uom = material.unit_of_measure?.code ?? '';
  const precision = material.unit_of_measure?.decimal_precision ?? 0;
  const maxQty = asQuantityNumber(material.on_hand_quantity);
  const statusBadge = getStockStatusBadge(material.stock_status);
  const typeBadge = getMaterialTypeBadge(material.material_type);

  const metaLine = [
    material.material_code?.trim() || null,
    material.category?.name?.trim() || null,
    material.dimensions?.trim() ? `Size ${material.dimensions.trim()}` : null,
    typeBadge.label,
  ]
    .filter(Boolean)
    .join(' · ');

  const adjustQty = (delta: number) => {
    const current = Number(quantityText);
    const base = Number.isNaN(current) ? 0 : current;
    const next = Math.max(
      1,
      Math.min(maxQty || 1, Math.round((base + delta) * 100) / 100)
    );
    setQuantityText(String(next));
    setLocalError(null);
  };

  const handleSubmit = async () => {
    const qty = Number(quantityText);
    if (!quantityText.trim() || !Number.isFinite(qty) || qty <= 0) {
      setLocalError('Enter a quantity greater than 0.');
      return;
    }
    if (qty > maxQty) {
      setLocalError(
        `Only ${formatQuantity(maxQty, precision)}${uom ? ` ${uom}` : ''} available.`
      );
      return;
    }
    setLocalError(null);
    await onSubmit({
      material_id: material.id,
      quantity: qty,
      purpose_of_use: purpose.trim() || null,
    });
  };

  const activeError = localError || errorMessage;

  return (
    <DialogModal
      visible={visible}
      onClose={onClose}
      disableBackdropClose={isSubmitting}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.modalScrollContent}
      >
        <View style={styles.modalHeaderRow}>
          <Text style={styles.modalTitle}>Request Tool</Text>
          <TouchableOpacity
            onPress={onClose}
            disabled={isSubmitting}
            style={styles.closeTapTarget}
          >
            <Text style={styles.closeText}>Close</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.summaryBox}>
          <Text style={styles.summaryTitle}>{material.material_name}</Text>
          {metaLine ? <Text style={styles.summaryMeta}>{metaLine}</Text> : null}
          <View style={styles.availRow}>
            <Badge label={statusBadge.label} tone={statusBadge.tone} />
            <Text style={styles.availText}>
              Available: {formatQuantity(maxQty, precision)}
              {uom ? ` ${uom}` : ''}
            </Text>
          </View>
        </View>

        <View style={styles.qtySection}>
          <Text style={styles.fieldLabel}>
            How many? {uom ? `(${uom})` : ''}
          </Text>
          <View style={styles.qtyRow}>
            <TouchableOpacity
              onPress={() => adjustQty(-1)}
              disabled={isSubmitting}
              style={styles.bigStepperBtn}
            >
              <Text style={styles.bigStepperText}>−</Text>
            </TouchableOpacity>
            <View style={styles.qtyInputWrap}>
              <TextField
                value={quantityText}
                onChangeText={(val) => {
                  setQuantityText(val);
                  setLocalError(null);
                }}
                keyboardType="decimal-pad"
                placeholder="1"
                editable={!isSubmitting}
                style={styles.qtyInputText}
              />
            </View>
            <TouchableOpacity
              onPress={() => adjustQty(1)}
              disabled={isSubmitting}
              style={styles.bigStepperBtn}
            >
              <Text style={styles.bigStepperText}>+</Text>
            </TouchableOpacity>
          </View>
        </View>

        <TextField
          label="Note (optional)"
          value={purpose}
          onChangeText={(val) => {
            setPurpose(val);
            setLocalError(null);
          }}
          placeholder="For which machine or job?"
          autoCapitalize="sentences"
          editable={!isSubmitting}
        />

        {activeError ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{activeError}</Text>
          </View>
        ) : null}

        <Button
          title="Request Tool"
          size="lg"
          onPress={() => void handleSubmit()}
          isLoading={isSubmitting}
        />
      </ScrollView>
    </DialogModal>
  );
}

interface ReturnToolModalProps {
  visible: boolean;
  request: StockRequest | null;
  isSubmitting: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onSubmit: (payload: {
    requestId: string;
    quantity: number;
    remarks?: string | null;
  }) => Promise<void>;
}

export function ReturnToolModal({
  visible,
  request,
  isSubmitting,
  errorMessage,
  onClose,
  onSubmit,
}: ReturnToolModalProps) {
  const [quantityText, setQuantityText] = useState('1');
  const [remarks, setRemarks] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (visible && request) {
      const remaining = asQuantityNumber(request.remaining_quantity);
      setQuantityText(remaining > 0 ? formatQuantity(remaining) : '1');
      setRemarks('');
      setLocalError(null);
    }
  }, [visible, request]);

  if (!request) return null;

  const remaining = asQuantityNumber(request.remaining_quantity);

  const handleSubmit = async () => {
    const qty = Number(quantityText);
    if (!quantityText.trim() || !Number.isFinite(qty) || qty <= 0) {
      setLocalError('Enter a valid return quantity greater than 0.');
      return;
    }
    if (qty > remaining) {
      setLocalError(
        `Remaining quantity: ${formatQuantity(remaining)}. You cannot return more than this.`
      );
      return;
    }
    setLocalError(null);
    await onSubmit({
      requestId: request.id,
      quantity: qty,
      remarks: remarks.trim() || null,
    });
  };

  const activeError = localError || errorMessage;

  return (
    <DialogModal
      visible={visible}
      onClose={onClose}
      disableBackdropClose={isSubmitting}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.modalScrollContent}
      >
        <View style={styles.modalHeaderRow}>
          <Text style={styles.modalTitle}>Return Tool</Text>
          <TouchableOpacity
            onPress={onClose}
            disabled={isSubmitting}
            style={styles.closeTapTarget}
          >
            <Text style={styles.closeText}>Close</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.summaryBox}>
          <Text style={styles.summaryTitle}>
            {request.material_name || 'Tool / Material'}
          </Text>
          <Text style={styles.summaryMeta}>
            {[
              request.material_code?.trim() || null,
              `Remaining: ${formatQuantity(remaining)}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>

        <View style={styles.qtySection}>
          <View style={styles.labelRowBetween}>
            <Text style={styles.fieldLabel}>Return Quantity</Text>
            <TouchableOpacity
              onPress={() => {
                setQuantityText(formatQuantity(remaining));
                setLocalError(null);
              }}
              disabled={isSubmitting}
            >
              <Text style={styles.maxLinkText}>
                Return All ({formatQuantity(remaining)})
              </Text>
            </TouchableOpacity>
          </View>
          <TextField
            value={quantityText}
            onChangeText={(val) => {
              setQuantityText(val);
              setLocalError(null);
            }}
            keyboardType="decimal-pad"
            placeholder={formatQuantity(remaining)}
            editable={!isSubmitting}
          />
        </View>

        <TextField
          label="Remarks (optional)"
          value={remarks}
          onChangeText={setRemarks}
          placeholder="Condition note, handover locker, etc."
          autoCapitalize="sentences"
          editable={!isSubmitting}
        />

        {activeError ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{activeError}</Text>
          </View>
        ) : null}

        <Button
          title="Confirm Return"
          size="lg"
          onPress={() => void handleSubmit()}
          isLoading={isSubmitting}
        />
      </ScrollView>
    </DialogModal>
  );
}

interface ReportIssueModalProps {
  visible: boolean;
  request: StockRequest | null;
  isSubmitting: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onSubmit: (payload: {
    requestId: string;
    quantity: number;
    category: string;
    custom_category?: string | null;
    description?: string | null;
    files?: PhotoAttachmentInput[];
  }) => Promise<void>;
}

export function ReportIssueModal({
  visible,
  request,
  isSubmitting,
  errorMessage,
  onClose,
  onSubmit,
}: ReportIssueModalProps) {
  const [quantityText, setQuantityText] = useState('1');
  const [category, setCategory] = useState<IssueCategoryOption>('Wear and Tear');
  const [customCategory, setCustomCategory] = useState('');
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState<PhotoAttachmentInput[]>([]);
  const [cameraVisible, setCameraVisible] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (visible && request) {
      const remaining = asQuantityNumber(request.remaining_quantity);
      setQuantityText(remaining > 0 ? formatQuantity(remaining) : '1');
      setCategory('Wear and Tear');
      setCustomCategory('');
      setDescription('');
      setPhotos([]);
      setCameraVisible(false);
      setLocalError(null);
    }
  }, [visible, request]);

  if (!request) return null;

  const remaining = asQuantityNumber(request.remaining_quantity);

  const handleConfirmPhoto = async (photo: PhotoAttachmentInput) => {
    setPhotos((prev) => [...prev, photo]);
    setCameraVisible(false);
  };

  const removePhoto = (indexToRemove: number) => {
    setPhotos((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleSubmit = async () => {
    const qty = Number(quantityText);
    if (!quantityText.trim() || !Number.isFinite(qty) || qty <= 0) {
      setLocalError('Enter a valid affected quantity greater than 0.');
      return;
    }
    if (qty > remaining) {
      setLocalError(
        `Remaining quantity: ${formatQuantity(remaining)}. You cannot report more than this.`
      );
      return;
    }
    if (category === 'Other' && !customCategory.trim()) {
      setLocalError('Please specify the issue category.');
      return;
    }
    setLocalError(null);
    await onSubmit({
      requestId: request.id,
      quantity: qty,
      category,
      custom_category: category === 'Other' ? customCategory.trim() : null,
      description: description.trim() || null,
      files: photos.length > 0 ? photos : undefined,
    });
  };

  const activeError = localError || errorMessage;

  return (
    <DialogModal
      visible={visible}
      onClose={onClose}
      disableBackdropClose={isSubmitting || cameraVisible}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.modalScrollContent}
      >
        <View style={styles.modalHeaderRow}>
          <Text style={styles.modalTitle}>Report Tool Issue</Text>
          <TouchableOpacity
            onPress={onClose}
            disabled={isSubmitting}
            style={styles.closeTapTarget}
          >
            <Text style={styles.closeText}>Close</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.summaryBox}>
          <Text style={styles.summaryTitle}>
            {request.material_name || 'Tool / Material'}
          </Text>
          <Text style={styles.summaryMeta}>
            {[
              request.material_code?.trim() || null,
              `Max affected qty: ${formatQuantity(remaining)}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>

        <TextField
          label="Issue Quantity *"
          value={quantityText}
          onChangeText={(val) => {
            setQuantityText(val);
            setLocalError(null);
          }}
          keyboardType="decimal-pad"
          editable={!isSubmitting}
        />

        <View style={styles.categorySection}>
          <Text style={styles.fieldLabel}>Issue Category *</Text>
          <View style={styles.categoryWrap}>
            {ISSUE_CATEGORIES.map((option) => {
              const selected = category === option;
              return (
                <TouchableOpacity
                  key={option}
                  onPress={() => {
                    setCategory(option);
                    setLocalError(null);
                  }}
                  disabled={isSubmitting}
                  style={[
                    styles.categoryChip,
                    selected && styles.categoryChipSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.categoryChipText,
                      selected && styles.categoryChipTextSelected,
                    ]}
                  >
                    {option}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {category === 'Other' ? (
          <TextField
            label="Custom Category *"
            value={customCategory}
            onChangeText={(val) => {
              setCustomCategory(val);
              setLocalError(null);
            }}
            placeholder="e.g., Broken handle, Electrical fault"
            autoCapitalize="sentences"
            editable={!isSubmitting}
          />
        ) : null}

        <TextField
          label="Description (optional)"
          value={description}
          onChangeText={setDescription}
          placeholder="What happened?"
          autoCapitalize="sentences"
          editable={!isSubmitting}
        />

        <View style={styles.photoSection}>
          <View style={styles.labelRowBetween}>
            <Text style={styles.fieldLabel}>Photo Proof (optional)</Text>
            <TouchableOpacity
              onPress={() => setCameraVisible(true)}
              disabled={isSubmitting}
              style={styles.addPhotoBtn}
            >
              <Icon name="alert" size={14} color={THEME.colors.primary} />
              <Text style={styles.addPhotoText}>Take Photo</Text>
            </TouchableOpacity>
          </View>

          {photos.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.photoRow}
            >
              {photos.map((photo, index) => (
                <View key={`${photo.uri}-${index}`} style={styles.photoThumbWrap}>
                  <Image source={{ uri: photo.uri }} style={styles.photoThumb} />
                  <TouchableOpacity
                    onPress={() => removePhoto(index)}
                    disabled={isSubmitting}
                    style={styles.removePhotoBtn}
                  >
                    <Text style={styles.removePhotoText}>x</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
          ) : null}
        </View>

        {activeError ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{activeError}</Text>
          </View>
        ) : null}

        <Button
          title="Submit Issue"
          variant="destructive"
          size="lg"
          onPress={() => void handleSubmit()}
          isLoading={isSubmitting}
        />
      </ScrollView>

      <CameraEvidenceModal
        visible={cameraVisible}
        checkpointTitle={`Photo Proof · ${request.material_name || 'Tool'}`}
        isUploading={false}
        onClose={() => setCameraVisible(false)}
        onConfirmPhoto={handleConfirmPhoto}
      />
    </DialogModal>
  );
}

const styles = StyleSheet.create({
  modalScrollContent: {
    gap: THEME.spacing.md,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: THEME.spacing.sm,
  },
  modalTitle: {
    fontSize: THEME.fontSize.lg,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
    flex: 1,
  },
  closeTapTarget: {
    paddingHorizontal: THEME.spacing.sm,
    paddingVertical: THEME.spacing.xs,
  },
  closeText: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '600',
    color: THEME.colors.textSecondary,
  },
  summaryBox: {
    backgroundColor: THEME.colors.background,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    gap: 4,
  },
  summaryTitle: {
    fontSize: THEME.fontSize.base,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  summaryMeta: {
    fontSize: THEME.fontSize.xs,
    color: THEME.colors.textSecondary,
  },
  availRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: THEME.spacing.sm,
    marginTop: 4,
  },
  availText: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  qtySection: {
    gap: THEME.spacing.xs,
  },
  fieldLabel: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '600',
    color: THEME.colors.textPrimary,
  },
  labelRowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: THEME.spacing.sm,
  },
  maxLinkText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '600',
    color: THEME.colors.primary,
  },
  qtyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  bigStepperBtn: {
    width: 54,
    height: 50,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
    backgroundColor: THEME.colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bigStepperText: {
    fontSize: 24,
    fontWeight: '700',
    color: THEME.colors.primary,
  },
  qtyInputWrap: {
    flex: 1,
  },
  qtyInputText: {
    textAlign: 'center',
    fontSize: THEME.fontSize.md,
    fontWeight: '700',
  },
  categorySection: {
    gap: THEME.spacing.sm,
  },
  categoryWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: THEME.spacing.sm,
  },
  categoryChip: {
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.full,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    backgroundColor: THEME.colors.background,
    minHeight: 38,
    justifyContent: 'center',
  },
  categoryChipSelected: {
    borderColor: THEME.colors.primary,
    backgroundColor: THEME.colors.primaryLight,
  },
  categoryChipText: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '600',
    color: THEME.colors.textSecondary,
  },
  categoryChipTextSelected: {
    color: THEME.colors.primary,
  },
  photoSection: {
    gap: THEME.spacing.sm,
  },
  addPhotoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: 6,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
    backgroundColor: THEME.colors.primaryLight,
  },
  addPhotoText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.primary,
  },
  photoRow: {
    gap: THEME.spacing.sm,
    paddingVertical: THEME.spacing.xs,
  },
  photoThumbWrap: {
    position: 'relative',
    width: 68,
    height: 68,
    borderRadius: THEME.borderRadius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
  },
  photoThumb: {
    width: '100%',
    height: '100%',
  },
  removePhotoBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: THEME.colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removePhotoText: {
    color: THEME.colors.primaryText,
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
  },
  errorBox: {
    padding: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: THEME.colors.dangerBg,
    borderWidth: 1,
    borderColor: THEME.colors.dangerBorder,
  },
  errorText: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '500',
    color: THEME.colors.dangerText,
  },
});

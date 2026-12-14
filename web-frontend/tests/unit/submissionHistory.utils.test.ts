import { describe, expect, it } from 'vitest';

import type { WorkOrderExecutionDetail } from '@/features/work-orders/types/execution.types';
import {
  evaluateExecutionConformity,
  isCheckpointResponseMismatch,
  matchesNumericExpected,
} from '@/features/work-orders/utils/submissionHistory.utils';

function makeDetail(overrides: {
  responseType: 'BOOLEAN' | 'NUMERIC' | 'TEXT';
  expectedValue?: string | null;
  booleanValue?: boolean | null;
  numericValue?: number | null;
  textValue?: string | null;
}): WorkOrderExecutionDetail {
  return {
    work_order: {
      id: 'wo-1',
      checklist: {
        checklist_template_version_id: 'ver-1',
        checkpoint_rules_snapshot: [
          {
            checklist_template_version_id: 'ver-1',
            template_checkpoint_id: 'cp-1',
            checkpoint_code: 'CP-01',
            prompt: 'Checkpoint',
            response_type: overrides.responseType,
            is_required: true,
            expected_value: overrides.expectedValue ?? null,
            display_order: 1,
          },
        ],
      },
    },
    responses: [
      {
        checklist_template_version_id: 'ver-1',
        template_checkpoint_id: 'cp-1',
        boolean_value: overrides.booleanValue ?? null,
        numeric_value: overrides.numericValue ?? null,
        text_value: overrides.textValue ?? null,
      },
    ],
    evidence: [],
    completeness: {
      total_checkpoints: 1,
      required_checkpoints: 1,
      required_answered: 1,
      required_unanswered: 0,
      optional_answered: 0,
      missing_required_photo_count: 0,
      missing_required_video_count: 0,
      missing_required_document_count: 0,
      missing_items: [],
      ready_for_submission: true,
    },
  } as unknown as WorkOrderExecutionDetail;
}

describe('evaluateExecutionConformity', () => {
  it('treats Yes expected with No response as non-conforming', () => {
    expect(
      evaluateExecutionConformity(
        makeDetail({
          responseType: 'BOOLEAN',
          expectedValue: 'Yes',
          booleanValue: false,
        })
      )
    ).toBe('non_conforming');
  });

  it('treats Yes expected with Yes response as conforming', () => {
    expect(
      evaluateExecutionConformity(
        makeDetail({
          responseType: 'BOOLEAN',
          expectedValue: 'Yes',
          booleanValue: true,
        })
      )
    ).toBe('conforming');
  });

  it('treats numeric readings below or above the expected value as non-conforming', () => {
    expect(
      evaluateExecutionConformity(
        makeDetail({
          responseType: 'NUMERIC',
          expectedValue: '10',
          numericValue: 8,
        })
      )
    ).toBe('non_conforming');
    expect(
      evaluateExecutionConformity(
        makeDetail({
          responseType: 'NUMERIC',
          expectedValue: '10',
          numericValue: 12,
        })
      )
    ).toBe('non_conforming');
    expect(
      evaluateExecutionConformity(
        makeDetail({
          responseType: 'NUMERIC',
          expectedValue: '10',
          numericValue: 10,
        })
      )
    ).toBe('conforming');
  });
});

describe('isCheckpointResponseMismatch', () => {
  it('flags opposite Yes/No and out-of-range numeric readings', () => {
    expect(
      isCheckpointResponseMismatch(
        { response_type: 'BOOLEAN', expected_value: 'Yes' },
        { boolean_value: false } as never
      )
    ).toBe(true);
    expect(
      isCheckpointResponseMismatch(
        { response_type: 'NUMERIC', expected_value: '40' },
        { numeric_value: 45.22 } as never
      )
    ).toBe(true);
    expect(
      isCheckpointResponseMismatch(
        { response_type: 'NUMERIC', expected_value: '40' },
        { numeric_value: 40 } as never
      )
    ).toBe(false);
  });
});

describe('matchesNumericExpected', () => {
  it('accepts range and comparison expected values', () => {
    expect(matchesNumericExpected(70, '60 - 80')).toBe(true);
    expect(matchesNumericExpected(50, '60 - 80')).toBe(false);
    expect(matchesNumericExpected(90, '60 - 80')).toBe(false);
    expect(matchesNumericExpected(2, '>= 2.0')).toBe(true);
    expect(matchesNumericExpected(1.5, '>= 2.0')).toBe(false);
  });
});

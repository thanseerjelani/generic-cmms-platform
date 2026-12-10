import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/axios/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

import { checklistsApi } from '@/features/checklists/api/checklists.api';
import { checklistKeys } from '@/features/checklists/api/checklists.keys';
import {
  addCheckpointSchema,
  createChecklistSchema,
} from '@/features/checklists/schemas/checklist.schemas';
import { validateExpectedValueForType } from '@/features/checklists/utils/checklist.utils';
import apiClient from '@/lib/axios/client';

const mockGet = vi.mocked(apiClient.get);
const mockPost = vi.mocked(apiClient.post);
const mockPut = vi.mocked(apiClient.put);
const mockDelete = vi.mocked(apiClient.delete);

describe('Checklists Rework API Contract & Validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('calls GET /checklist-templates with search, date range, sort, and pagination', async () => {
    mockGet.mockResolvedValueOnce({ data: { items: [], total: 0, page: 1, page_size: 10, total_pages: 0 } });

    await checklistsApi.listChecklists({
      search: 'CHKLIB-001',
      created_from: '2026-12-01',
      created_to: '2026-12-09',
      sort_by: 'name',
      sort_dir: 'asc',
      is_active: true,
      page: 1,
      page_size: 10,
    });

    expect(mockGet).toHaveBeenCalledWith('/checklist-templates', {
      params: {
        search: 'CHKLIB-001',
        created_from: '2026-12-01',
        created_to: '2026-12-09',
        sort_by: 'name',
        sort_dir: 'asc',
        is_active: true,
        page: 1,
        page_size: 10,
      },
      signal: undefined,
    });
  });

  it('calls GET /checklist-templates/export as blob with active filters', async () => {
    const fakeBlob = new Blob(['Checklist Name\nCleaning'], { type: 'text/csv' });
    mockGet.mockResolvedValueOnce({ data: fakeBlob });

    const blob = await checklistsApi.exportChecklistsCsv({
      search: 'Cleaning',
      created_from: '2026-12-01',
    });

    expect(blob).toBe(fakeBlob);
    expect(mockGet).toHaveBeenCalledWith('/checklist-templates/export', {
      params: { search: 'Cleaning', created_from: '2026-12-01' },
      responseType: 'blob',
    });
  });

  it('supports flat create, draft branching, flat checkpoint CRUD, publish, retire, and draft delete', async () => {
    mockPost.mockResolvedValue({ data: { id: 'ver-1' } });
    mockPut.mockResolvedValue({ data: { id: 'ver-1' } });
    mockDelete.mockResolvedValue({ data: { id: 'ver-1' } });

    await checklistsApi.createChecklist({
      name: 'Compressor Checks',
      description: 'Generic',
      checkpoints: [
        {
          code: 'CP-01',
          prompt_snapshot: 'Check oil level',
          response_type: 'BOOLEAN',
          expected_value: 'Yes',
          instructions: 'Check sight glass',
        },
      ],
    });
    expect(mockPost).toHaveBeenCalledWith('/checklist-templates', expect.objectContaining({
      name: 'Compressor Checks',
    }));

    await checklistsApi.createDraftFromPublished('tpl-1', { source_version_id: 'ver-1' });
    expect(mockPost).toHaveBeenCalledWith('/checklist-templates/tpl-1/draft-versions', {
      source_version_id: 'ver-1',
    });

    await checklistsApi.addCheckpointToDraft('ver-2', {
      code: 'CP-02',
      prompt_snapshot: 'Record pressure',
      response_type: 'NUMERIC',
      expected_value: '7.5',
    });
    expect(mockPost).toHaveBeenCalledWith('/checklist-template-versions/ver-2/checkpoints', {
      code: 'CP-02',
      prompt_snapshot: 'Record pressure',
      response_type: 'NUMERIC',
      expected_value: '7.5',
    });

    await checklistsApi.updateCheckpointInDraft('ver-2', 'cp-2', { expected_value: '8.0' });
    expect(mockPut).toHaveBeenCalledWith(
      '/checklist-template-versions/ver-2/checkpoints/cp-2',
      { expected_value: '8.0' }
    );

    await checklistsApi.reorderCheckpointsInDraft('ver-2', { checkpoint_ids: ['cp-2', 'cp-1'] });
    expect(mockPut).toHaveBeenCalledWith(
      '/checklist-template-versions/ver-2/checkpoints/reorder',
      { checkpoint_ids: ['cp-2', 'cp-1'] }
    );

    await checklistsApi.removeCheckpointFromDraft('ver-2', 'cp-2');
    expect(mockDelete).toHaveBeenCalledWith('/checklist-template-versions/ver-2/checkpoints/cp-2');

    await checklistsApi.publishVersion('ver-2');
    expect(mockPost).toHaveBeenCalledWith('/checklist-template-versions/ver-2/publish', {});

    await checklistsApi.retireChecklist('tpl-1', { reason: 'Superseded' });
    expect(mockPost).toHaveBeenCalledWith('/checklist-templates/tpl-1/retire', {
      reason: 'Superseded',
    });

    await checklistsApi.deleteDraftChecklist('tpl-draft');
    expect(mockDelete).toHaveBeenCalledWith('/checklist-templates/tpl-draft');
  });

  it('produces deterministic hierarchical query keys', () => {
    expect(checklistKeys.list({ page: 1, page_size: 10 })).toEqual([
      'checklists',
      'list',
      { page: 1, page_size: 10 },
    ]);
    expect(checklistKeys.detail('tpl-1')).toEqual(['checklists', 'detail', 'tpl-1']);
    expect(checklistKeys.versionDetail('ver-1')).toEqual(['checklists', 'versions', 'detail', 'ver-1']);
  });

  it('validates expected values strictly by response type and rejects duplicate codes', () => {
    expect(validateExpectedValueForType('BOOLEAN', 'Yes')).toBeNull();
    expect(validateExpectedValueForType('BOOLEAN', 'false')).toBeNull();
    expect(validateExpectedValueForType('BOOLEAN', 'maybe')).not.toBeNull();

    expect(validateExpectedValueForType('NUMERIC', '7.5')).toBeNull();
    expect(validateExpectedValueForType('NUMERIC', '>= 2.0')).toBeNull();
    expect(validateExpectedValueForType('NUMERIC', '60 - 80')).toBeNull();
    expect(validateExpectedValueForType('NUMERIC', 'abc')).not.toBeNull();

    expect(validateExpectedValueForType('TEXT', 'Normal')).toBeNull();

    const dupResult = createChecklistSchema.safeParse({
      name: 'Dup Test',
      description: '',
      checkpoints: [
        { code: 'cp-01', prompt_snapshot: 'One', response_type: 'BOOLEAN', expected_value: 'Yes', instructions: '' },
        { code: 'CP-01', prompt_snapshot: 'Two', response_type: 'TEXT', expected_value: '', instructions: '' },
      ],
    });
    expect(dupResult.success).toBe(false);

    const invalidAdd = addCheckpointSchema.safeParse({
      code: 'CP-99',
      prompt_snapshot: 'Measure temp',
      response_type: 'NUMERIC',
      expected_value: 'hot',
    });
    expect(invalidAdd.success).toBe(false);
  });
});

import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { byDataId, findDataId, mockApi, show } from '../career-page-test-support';
import { PositionsPage } from './positions-page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('positions page', () => {
  it('sends the industry typed for a job and shows it on the job', async () => {
    const saved: unknown[] = [];
    const fetchMock = mockApi({
      'GET /api/positions': () => ({ body: { items: saved } }),
      'POST /api/positions': (body) => {
        const item = { id: '22222222-2222-4222-8222-222222222222', endDate: null, description: null, leaveReason: null, estimated: false, achievements: [], ...(body as object) };
        saved.push(item);
        return { status: 201, body: item };
      },
    });
    show('/positions', <PositionsPage />);
    fireEvent.click(await findDataId('position-add'));
    fireEvent.change(byDataId('position-form-company'), { target: { value: 'Công ty A' } });
    fireEvent.change(byDataId('position-form-title'), { target: { value: 'Quản lý kho' } });
    fireEvent.change(byDataId('position-form-startDate'), { target: { value: '2021-03-01' } });
    fireEvent.change(byDataId('position-form-industry'), { target: { value: '  Dược phẩm ' } });
    fireEvent.click(byDataId('position-form-save'));

    await waitFor(() => expect(document.querySelectorAll('[data-id=position-item]')).toHaveLength(1));
    const post = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'POST');
    expect(JSON.parse(String((post?.[1] as RequestInit).body))).toMatchObject({ company: 'Công ty A', title: 'Quản lý kho', industry: 'Dược phẩm' });
    expect(byDataId('position-item').textContent).toContain('Dược phẩm');
  });
});

import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { byDataId, findDataId, mockApi, show } from './career-page-test-support';
import { mcpAddCommand, MCP_SERVER_NAME } from './connect/tokens-api';
import { ConnectAiPage } from './pages/connect-ai-page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const TOKEN = `ht_${'a'.repeat(39)}WXYZ`;
const INFO = { id: '11111111-1111-4111-8111-111111111111', name: 'Laptop', scope: 'read_write', last4: 'WXYZ', createdAt: '2026-11-28T10:00:00.000Z', lastUsedAt: null, money: false, expiresAt: '2027-02-26T10:00:00.000Z' };

describe('the command', () => {
  it('adds this site’s /mcp to Claude Code under the server name of the web host', () => {
    expect(MCP_SERVER_NAME).toBe('hanhtrinh');
    expect(mcpAddCommand('https://example.test', TOKEN)).toBe(
      `claude mcp add --transport http hanhtrinh https://example.test/mcp --header "Authorization: Bearer ${TOKEN}"`,
    );
  });
});

describe('connect AI page', () => {
  it('makes a token, shows it once with the command and copies it', async () => {
    let tokens: unknown[] = [];
    const posted: unknown[] = [];
    mockApi({
      'GET /api/tokens': () => ({ body: { items: tokens } }),
      'POST /api/tokens': (body) => {
        posted.push(body);
        tokens = [INFO];
        return { status: 201, body: { token: TOKEN, info: INFO } };
      },
    });
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    show('/connect-ai', <ConnectAiPage />);
    await findDataId('token-list-empty');

    fireEvent.click(byDataId('token-form-save'));
    expect(byDataId('token-form-name-error').textContent).not.toBe('');
    expect(posted).toEqual([]);

    fireEvent.change(byDataId('token-form-name'), { target: { value: ' Laptop ' } });
    fireEvent.click(byDataId('token-form-save'));
    await findDataId('token-created');
    expect(posted).toEqual([{ name: 'Laptop', scope: 'read_write', money: false, lifetimeDays: 90 }]);
    expect(byDataId('token-value').textContent).toBe(TOKEN);
    expect(byDataId('token-command').textContent).toBe(mcpAddCommand(window.location.origin, TOKEN));

    fireEvent.click(byDataId('copy-command'));
    await waitFor(() => expect(byDataId('copy-command-status').textContent).toBe('Đã chép.'));
    expect(writeText).toHaveBeenCalledWith(mcpAddCommand(window.location.origin, TOKEN));

    await findDataId('token-item');
    expect(byDataId('token-ending').textContent).toContain('WXYZ');
    expect(byDataId('token-last-used').textContent).toBe('Chưa dùng lần nào');

    fireEvent.click(byDataId('token-created-done'));
    expect(document.querySelector('[data-id=token-created]')).toBeNull();
    expect(document.body.textContent).not.toContain(TOKEN);
  });

  it('revokes a token only after the inline confirmation', async () => {
    let tokens: unknown[] = [INFO];
    const deleted: string[] = [];
    mockApi({
      'GET /api/tokens': () => ({ body: { items: tokens } }),
      [`DELETE /api/tokens/${INFO.id}`]: () => {
        deleted.push(INFO.id);
        tokens = [];
        return { status: 204 };
      },
    });
    show('/connect-ai', <ConnectAiPage />);
    await findDataId('token-item');
    fireEvent.click(byDataId('token-revoke'));
    expect(deleted).toEqual([]);
    fireEvent.click(byDataId('token-revoke-confirm'));
    await findDataId('token-list-empty');
    expect(deleted).toEqual([INFO.id]);
  });

  it('says so when the account already has the most tokens allowed', async () => {
    mockApi({
      'GET /api/tokens': () => ({ body: { items: [] } }),
      'POST /api/tokens': () => ({ status: 409, body: { error: 'too-many-tokens', limit: 20 } }),
    });
    show('/connect-ai', <ConnectAiPage />);
    await findDataId('token-list-empty');
    fireEvent.change(byDataId('token-form-name'), { target: { value: 'One more' } });
    fireEvent.click(byDataId('token-form-save'));
    await waitFor(() => expect(byDataId('token-form-error').textContent).toContain('20 token'));
  });
});

describe('work sync settings', () => {
  const DEFAULTS = { idleGapMinutes: 10, settledAfterMinutes: 20, scanDays: 3, minLogMinutes: 5, skipFolders: [] };
  const FOLDERS = { max: 20, textMax: 200 };
  const LIMITS = { idleGapMinutes: [1, 120], settledAfterMinutes: [5, 240], scanDays: [1, 30], minLogMinutes: [1, 60] };

  it('refuses a value out of range, saves a default as null and shows what was saved', async () => {
    const put: unknown[] = [];
    mockApi({
      'GET /api/tokens': () => ({ body: { items: [] } }),
      'GET /api/work-sync-settings': () => ({ body: { settings: { ...DEFAULTS, scanDays: 7, skipFolders: ['/personal'] }, defaults: DEFAULTS, limits: LIMITS, skipFolders: FOLDERS } }),
      'PUT /api/work-sync-settings': (body) => {
        put.push(body);
        return { body: { settings: { ...DEFAULTS, idleGapMinutes: 15, skipFolders: ['/personal', '-sandbox'] }, defaults: DEFAULTS, limits: LIMITS, skipFolders: FOLDERS } };
      },
    });
    show('/connect-ai', <ConnectAiPage />);
    await findDataId('work-sync-form');
    expect((byDataId('work-sync-form-scanDays') as HTMLInputElement).value).toBe('7');
    expect((byDataId('work-sync-form-skipFolders') as HTMLTextAreaElement).value).toBe('/personal');

    fireEvent.change(byDataId('work-sync-form-idleGapMinutes'), { target: { value: '500' } });
    fireEvent.click(byDataId('work-sync-form-save'));
    expect(byDataId('work-sync-form-idleGapMinutes-error').textContent).toContain('1 đến 120');
    expect(put).toEqual([]);

    fireEvent.change(byDataId('work-sync-form-idleGapMinutes'), { target: { value: '15' } });
    fireEvent.change(byDataId('work-sync-form-scanDays'), { target: { value: '3' } });
    fireEvent.change(byDataId('work-sync-form-skipFolders'), { target: { value: ' /personal \n\n-sandbox' } });
    fireEvent.click(byDataId('work-sync-form-save'));
    await findDataId('work-sync-saved');
    expect(put).toEqual([{ idleGapMinutes: 15, settledAfterMinutes: null, scanDays: null, minLogMinutes: null, skipFolders: ['/personal', '-sandbox'] }]);
    expect((byDataId('work-sync-form-skipFolders') as HTMLTextAreaElement).value).toBe('/personal\n-sandbox');
    expect((byDataId('work-sync-form-scanDays') as HTMLInputElement).value).toBe('3');
  });
});

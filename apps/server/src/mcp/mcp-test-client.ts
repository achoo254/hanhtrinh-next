/**
 * A small MCP client for the server's tests: personal tokens made directly in the database, and tools/call through
 * POST /mcp, answered as a success, a tool error (`{error: {code, message}}`) or a JSON-RPC refusal.
 */
import { expect } from 'vitest';
import type { TestApp } from '../test-support';
import { RPC } from './mcp-server';
import { createToken, type TokenScope } from './personal-tokens';

export interface ToolFailure {
  readonly code: string;
  readonly message: string;
}

export interface McpTestClient {
  token(accountId: string, scope: TokenScope): Promise<string>;
  /** The tool's structured result; fails the test when the tool errs. */
  ok(token: string, name: string, args?: object): Promise<Record<string, unknown>>;
  /** The tool's error; fails the test when the tool succeeds. */
  fail(token: string, name: string, args?: object): Promise<ToolFailure>;
  /** Expects the JSON-RPC insufficient-scope refusal (a read token calling a write tool). */
  refusedScope(token: string, name: string, args?: object): Promise<void>;
}

interface ToolResult {
  readonly isError: boolean;
  readonly structuredContent?: Record<string, unknown>;
  readonly content: readonly { readonly text: string }[];
}

export function mcpTestClient(app: TestApp): McpTestClient {
  let nextId = 1;
  const call = (token: string, name: string, args: object) =>
    app
      .http()
      .post('/mcp')
      .set('Authorization', `Bearer ${token}`)
      .send({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name, arguments: args } });

  async function result(token: string, name: string, args: object): Promise<ToolResult> {
    const res = await call(token, name, args);
    expect(res.status).toBe(200);
    expect(res.body, JSON.stringify(res.body)).toHaveProperty('result');
    return (res.body as { result: ToolResult }).result;
  }

  return {
    async token(accountId, scope) {
      return (await createToken(app.handle.db, accountId, { name: scope, scope, money: true }, new Date())).token;
    },
    async ok(token, name, args = {}) {
      const answer = await result(token, name, args);
      expect(answer.isError, `${name}: ${answer.content[0]?.text ?? ''}`).toBe(false);
      return answer.structuredContent ?? {};
    },
    async fail(token, name, args = {}) {
      const answer = await result(token, name, args);
      expect(answer.isError, `${name} should fail`).toBe(true);
      return (JSON.parse(answer.content[0]?.text ?? '{}') as { error: ToolFailure }).error;
    },
    async refusedScope(token, name, args = {}) {
      const res = await call(token, name, args);
      expect(res.body, name).toMatchObject({ error: { code: RPC.INSUFFICIENT_SCOPE } });
    },
  };
}

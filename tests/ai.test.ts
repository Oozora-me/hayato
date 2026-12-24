import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiError, chatComplete } from '@/lib/server/ai';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function okBody(content: string, extra: Record<string, unknown> = {}) {
  return {
    choices: [{ message: { role: 'assistant', content, ...extra }, finish_reason: 'stop' }],
  };
}

describe('chatComplete: DeepSeek 思考预算处理', () => {
  beforeEach(() => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    vi.stubEnv('AI_DEFAULT_PROVIDER', 'zhipu');
    vi.stubEnv('DEEPSEEK_THINKING', '');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('默认关闭推理思考，避免思考耗尽 max_tokens 导致正文为空', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(okBody('点评正文')));
    vi.stubGlobal('fetch', fetchMock);
    const result = await chatComplete({
      provider: 'deepseek',
      messages: [{ role: 'user', content: '点评这副牌' }],
    });
    expect(result.content).toBe('点评正文');
    expect(result.model).toBe('deepseek-flash');
    const payload = JSON.parse(String((fetchMock.mock.calls[0] as unknown[])[1] && ((fetchMock.mock.calls[0] as unknown[])[1] as RequestInit).body));
    expect(payload.thinking).toEqual({ type: 'disabled' });
    expect(payload.max_tokens).toBe(1200);
  });

  it('正文为空且 finish_reason=length 时会自动重试一次', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          choices: [{ message: { content: '', reasoning_content: '思考中…' }, finish_reason: 'length' }],
        }),
      )
      .mockResolvedValueOnce(jsonResponse(okBody('重试后的正文')));
    vi.stubGlobal('fetch', fetchMock);
    const result = await chatComplete({
      provider: 'deepseek',
      messages: [{ role: 'user', content: '点评' }],
    });
    expect(result.content).toBe('重试后的正文');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('重试后仍为空且被截断时给出明确的截断错误', async () => {
    const body = {
      choices: [{ message: { content: '', reasoning_content: '全是思考' }, finish_reason: 'length' }],
    };
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(body)));
    await expect(
      chatComplete({ provider: 'deepseek', messages: [{ role: 'user', content: '点评' }] }),
    ).rejects.toMatchObject({ code: 'MODEL_TRUNCATED', status: 502 });
  });

  it('内容策略拦截不重试并返回内容过滤错误', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ choices: [{ message: { content: '' }, finish_reason: 'content_filter' }] }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      chatComplete({ provider: 'deepseek', messages: [{ role: 'user', content: '点评' }] }),
    ).rejects.toSatisfy((e: unknown) => e instanceof AiError && e.code === 'MODEL_CONTENT_FILTERED');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('DEEPSEEK_THINKING=on 时保留思考模式', async () => {
    vi.stubEnv('DEEPSEEK_THINKING', 'on');
    const fetchMock = vi.fn(async () =>
      jsonResponse({ choices: [{ message: { content: '正文', reasoning_content: '思考' }, finish_reason: 'stop' }] }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const result = await chatComplete({ provider: 'deepseek', messages: [{ role: 'user', content: '点评' }] });
    const payload = JSON.parse(String(((fetchMock.mock.calls[0] as unknown[])[1] as RequestInit).body));
    expect(payload.thinking).toBeUndefined();
    expect(result.content).toBe('正文');
  });
});

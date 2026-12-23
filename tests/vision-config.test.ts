import { describe, expect, it } from 'vitest';
import { NO_VISION_CONFIG_MESSAGE, resolveVisionConfig } from '@/lib/server/vision-config';

describe('vision-config: 内置视觉模型与自定义 Key 选择', () => {
  it('用户填写自己的 Key 时完全按用户的地址与模型走', () => {
    const result = resolveVisionConfig({
      clientKey: ' client-key ',
      clientBaseUrl: 'https://my.example/v1 ',
      clientModel: ' my-vl ',
      envKey: 'env-key',
      envBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      envModel: 'glm-4v-flash',
    });
    expect(result).toEqual({
      ok: true,
      config: {
        apiKey: 'client-key',
        baseUrl: 'https://my.example/v1',
        model: 'my-vl',
        builtin: false,
      },
    });
  });

  it('未填写 Key 时复用服务端内置配置，并忽略客户端残留的默认地址/模型', () => {
    const result = resolveVisionConfig({
      clientKey: '',
      clientBaseUrl: 'https://api.openai.com/v1',
      clientModel: 'gpt-4o-mini',
      envKey: 'env-key',
      envBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      envModel: 'glm-4v-flash',
    });
    expect(result).toEqual({
      ok: true,
      config: {
        apiKey: 'env-key',
        baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
        model: 'glm-4v-flash',
        builtin: true,
      },
    });
  });

  it('既没有自定义 Key 也没有内置配置时返回未配置提示', () => {
    const result = resolveVisionConfig({ clientKey: '  ', envKey: '' });
    expect(result).toEqual({ ok: false, code: 'NO_VISION_CONFIG', message: NO_VISION_CONFIG_MESSAGE });
  });
});

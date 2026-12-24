'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

/**
 * 页面访问埋点：每次路由变化上报一次 path 与来源。
 * 同一会话内同一路径只上报一次；/admin 与 /api 不上报。
 * 只发送路径与 referrer，访客标识由服务端按 IP+UA+日期哈希临时生成，不保存原始 IP。
 */
export function AnalyticsTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname || pathname.startsWith('/admin') || pathname.startsWith('/api')) return;
    try {
      const key = `hayato:pv:${pathname}`;
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, '1');
    } catch {
      /* sessionStorage 不可用时仍然上报 */
    }
    const referrer = document.referrer || '';
    void fetch('/api/analytics/view', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: pathname, referrer }),
      keepalive: true,
    }).catch(() => {
      /* 埋点失败不影响页面 */
    });
  }, [pathname]);

  return null;
}

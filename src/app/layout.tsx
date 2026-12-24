import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import { GlobalTooltip } from '@/components/global-tooltip';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Hayato · 桥牌牌谱工作台',
    template: '%s · Hayato',
  },
  description:
    'Hayato 是一个面向桥牌复盘与教学的 PBN 工作台：解析与编辑 PBN、浏览器内双明手分析、专业赛事牌谱存档，以及适合投屏的大屏演示模式。',
  applicationName: 'Hayato',
  keywords: ['桥牌', 'PBN', '双明手', 'double dummy', '桥牌复盘', '桥牌教学', 'USBC'],
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f2ede2' },
    { media: '(prefers-color-scheme: dark)', color: '#0b1210' },
  ],
};

const themeScript = `(function(){try{var s=localStorage.getItem('bd-theme');var d=s==='dark'||(!s&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light';}catch(e){document.documentElement.dataset.theme='light';}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning data-scroll-behavior="smooth">
      <head>
        <Script id="bd-theme" strategy="beforeInteractive">
          {themeScript}
        </Script>
      </head>
      {/* body 也声明 suppressHydrationWarning：浏览器扩展常向 body/html 注入属性，避免误报水合不一致 */}
      <body suppressHydrationWarning>
        {children}
        <GlobalTooltip />
      </body>
    </html>
  );
}

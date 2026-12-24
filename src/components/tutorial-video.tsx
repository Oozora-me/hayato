'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CirclePlay, X } from 'lucide-react';

const DEFAULT_VIDEO_SRC = '/tutorial/hayato-tour.mp4';
const DEFAULT_POSTER_SRC = '/tutorial/hayato-tour-poster.jpg';
const MANIFEST_SRC = '/tutorial/manifest.json';

interface TutorialAssets {
  src: string;
  poster: string;
}

/** 首页「使用视频」按钮：弹窗播放内嵌教程视频（直接读取 public/tutorial 下的 mp4） */
export function TutorialVideo() {
  const [open, setOpen] = useState(false);
  const [assets, setAssets] = useState<TutorialAssets>({ src: DEFAULT_VIDEO_SRC, poster: DEFAULT_POSTER_SRC });
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const close = useCallback(() => setOpen(false), []);

  // 重新录制视频后 manifest.json 会带上内容哈希版本号，自动绕过浏览器缓存
  useEffect(() => {
    let cancelled = false;
    fetch(`${MANIFEST_SRC}?t=${Date.now()}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { video?: string; poster?: string } | null) => {
        if (cancelled || !data) return;
        setAssets({
          src: typeof data.video === 'string' && data.video.startsWith('/tutorial/') ? data.video : DEFAULT_VIDEO_SRC,
          poster: typeof data.poster === 'string' && data.poster.startsWith('/tutorial/') ? data.poster : DEFAULT_POSTER_SRC,
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      const video = videoRef.current;
      if (video) video.pause();
    };
  }, [open, close]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn btn-outline px-4.5 py-2.5 text-[14px]"
        title="观看 Hayato 使用视频"
      >
        <CirclePlay size={15} /> 使用视频
      </button>

      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label="Hayato 使用视频"
            onClick={(e) => {
              if (e.target === e.currentTarget) close();
            }}
          >
            <div className="w-full max-w-4xl overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
              <div className="flex items-center justify-between gap-3 border-b border-line/80 px-4 py-2.5">
                <div className="min-w-0">
                  <div className="text-[13.5px] font-semibold text-ink">Hayato 使用视频</div>
                  <div className="truncate text-[11.5px] text-muted">赛事存档 · 双明手分析 · 实战复盘 · 投屏讲解 · 本地牌库</div>
                </div>
                <button type="button" onClick={close} className="btn-icon h-8 w-8 shrink-0" title="关闭（Esc）" aria-label="关闭视频">
                  <X size={16} />
                </button>
              </div>
              <div className="bg-black">
                <video
                  ref={videoRef}
                  src={assets.src}
                  poster={assets.poster}
                  controls
                  autoPlay
                  playsInline
                  preload="metadata"
                  className="block aspect-video h-auto w-full"
                />
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

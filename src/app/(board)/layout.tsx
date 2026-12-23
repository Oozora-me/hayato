export default function BoardLayout({ children }: { children: React.ReactNode }) {
  return <div className="relative z-[1] min-h-screen">{children}</div>;
}

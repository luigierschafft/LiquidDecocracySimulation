import { VirtueSideBorders } from '@/components/play/VirtueSideBorders'

export default function PlayLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <VirtueSideBorders />
      {/* Content sits between the fixed virtue borders */}
      <div className="px-[11vw] sm:px-12">
        {children}
      </div>
    </div>
  )
}

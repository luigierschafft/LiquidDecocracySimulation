import Image from 'next/image'

/** The Mungo side panel next to the chat: big mascot picture plus a short intro. */
export function MungoPanel({ children }: { children?: React.ReactNode }) {
  return (
    <aside className="rounded-2xl bg-gradient-to-b from-amber-50 to-orange-50 border border-amber-200/60 p-5 flex lg:flex-col items-center gap-4 lg:gap-3 lg:text-center lg:sticky lg:top-20">
      <Image
        src="/mongoose.png"
        alt="Mungo, the mongoose"
        width={200}
        height={200}
        priority
        className="w-20 h-auto lg:w-40 shrink-0 drop-shadow-lg"
      />
      <div className="space-y-2 min-w-0">
        <p className="text-lg font-black text-gray-900 leading-snug">Hi, I&apos;m Mungo!</p>
        <p className="text-sm text-gray-600 leading-relaxed">
          I help you find a topic or start a new one, explain it, and show what people really said for and against. Your opinion is yours: I never tell you how to vote.
        </p>
        {children}
      </div>
    </aside>
  )
}

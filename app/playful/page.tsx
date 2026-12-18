import Image from 'next/image'
import Link from 'next/link'

export default function PlayPage() {
  return (
    <div className="min-h-screen flex flex-col items-center px-2 sm:px-4 pt-6 md:pt-12 lg:pt-16 pb-12">

      {/* ── Top area: title + Traditional button + Mongoose ── */}
      <div className="w-full max-w-xs md:max-w-lg lg:max-w-4xl relative mb-10 md:mb-14">

        {/* Greeting text */}
        <div className="pr-16 md:pr-44 lg:pr-56 pt-1">
          <p className="text-xl md:text-3xl lg:text-5xl font-black text-gray-900 leading-snug">
            Hello, Thank you<br />
            for being here!<br />
            What would you<br />
            like to do today?
          </p>
        </div>

        {/* Mongoose – floats to the right, overlapping text */}
        <div className="absolute -right-2 top-8 md:right-0 md:-top-2 lg:right-4 w-[156px] md:w-[180px] lg:w-[240px] pointer-events-none bg-transparent">
          <Image
            src="/mongoose.png"
            alt="Mongoose mascot"
            width={156}
            height={182}
            priority
            placeholder="empty"
            className="drop-shadow-lg bg-transparent w-full h-auto"
            style={{ background: 'transparent' }}
          />
        </div>
      </div>

      {/* ── 3 main action buttons ── */}
      <div className="w-full max-w-xs md:max-w-lg lg:max-w-4xl grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-6">
        <Link href="/playful/topics" className="block h-full">
          <div className="bg-gradient-to-r from-amber-400 to-orange-400 rounded-[2rem] px-6 py-5 lg:py-8 h-full flex items-center justify-center text-center text-xl lg:text-2xl font-bold text-gray-900 shadow-md hover:shadow-lg hover:-translate-y-0.5 active:scale-95 transition-transform">
            Choose a topic to<br />speak and sense
          </div>
        </Link>

        <Link href="/playful/help" className="block h-full">
          <div className="bg-gradient-to-r from-amber-400 to-orange-400 rounded-[2rem] px-6 py-5 lg:py-8 h-full flex items-center justify-center text-center text-xl lg:text-2xl font-bold text-gray-900 shadow-md hover:shadow-lg hover:-translate-y-0.5 active:scale-95 transition-transform">
            I just want to help<br />where I can
          </div>
        </Link>

        <Link href="/playful/delegation" className="block h-full">
          <div className="bg-gradient-to-r from-amber-400 to-orange-400 rounded-[2rem] px-6 py-5 lg:py-8 h-full flex items-center justify-center text-center text-xl lg:text-2xl font-bold text-gray-900 shadow-md hover:shadow-lg hover:-translate-y-0.5 active:scale-95 transition-transform">
            Organize my<br />delegation
          </div>
        </Link>
      </div>

      {/* ── Choose Platform ── */}
      <div className="w-full max-w-xs md:max-w-sm mt-6 md:mt-8">
        <Link href="/platform-select" className="block">
          <div className="bg-gradient-to-r from-amber-400 to-orange-400 rounded-[2rem] px-6 py-5 text-center text-xl font-bold text-gray-900 shadow-md hover:shadow-lg hover:-translate-y-0.5 active:scale-95 transition-transform">
            Choose Platform
          </div>
        </Link>
      </div>

    </div>
  )
}

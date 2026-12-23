import type { ReactNode } from 'react';

interface AuthLayoutProps {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}

export function CricketLogo({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <circle cx="20" cy="20" r="18" fill="#B92B2B" />
      <circle cx="20" cy="20" r="17.25" stroke="white" strokeOpacity="0.25" strokeWidth="1.5" />
      <path
        d="M11 8C16 14 16 26 11 32"
        stroke="white"
        strokeWidth="1.6"
        strokeDasharray="2.5 2.5"
        strokeLinecap="round"
      />
      <path
        d="M29 8C24 14 24 26 29 32"
        stroke="white"
        strokeWidth="1.6"
        strokeDasharray="2.5 2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function AuthLayout({ title, subtitle, children, footer }: AuthLayoutProps) {
  return (
    <div className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-12">
      {/* Left cricket-themed brand panel */}
      <aside className="pitch-grid-bg relative flex flex-col justify-between px-6 py-8 text-white sm:px-10 lg:col-span-5 lg:px-12 lg:py-12">
        <div className="flex items-center gap-3">
          <CricketLogo className="h-9 w-9 shrink-0" />
          <div>
            <p className="font-display text-xl font-bold tracking-tight text-white">
              Krikbuzz <span className="text-amber-300">Live</span>
            </p>
            <p className="text-xs font-medium tracking-wider text-emerald-100/80 uppercase">
              Match Centre
            </p>
          </div>
        </div>

        <div className="my-8 max-w-md lg:my-0">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-emerald-100">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            Day 1 &middot; Foundation &amp; Auth
          </span>
          <h1 className="mt-5 font-display text-3xl leading-tight font-bold tracking-tight sm:text-4xl">
            Every ball, wicket, and partnership in one place.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-emerald-100/85 sm:text-base">
            Sign in or create your fan account to access the Krikbuzz Live platform.
            Public registrations start with the fan role while match-centre features
            roll out next.
          </p>
        </div>

        <div className="hidden items-center gap-6 border-t border-white/15 pt-6 text-xs text-emerald-100/75 lg:flex">
          <div>
            <p className="font-semibold text-white">JWT + bcrypt</p>
            <p>Secured authentication</p>
          </div>
          <div className="h-8 w-px bg-white/15" />
          <div>
            <p className="font-semibold text-white">Role-based access</p>
            <p>Fan &amp; admin separation</p>
          </div>
        </div>
      </aside>

      {/* Right form panel */}
      <main className="flex items-center justify-center px-6 py-10 sm:px-10 lg:col-span-7 lg:py-12">
        <div className="w-full max-w-md">
          <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm sm:p-9">
            <div className="mb-6">
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                {title}
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">{subtitle}</p>
            </div>

            {children}

            <div className="mt-6 border-t border-slate-100 pt-5 text-center text-sm text-slate-600">
              {footer}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

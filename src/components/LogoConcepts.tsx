import { Check } from 'lucide-react';

export type LogoConceptId = 'folio' | 'shirorekha' | 'axis';

export interface LogoConceptMeta {
  id: LogoConceptId;
  roman: string;
  name: string;
  note: string;
}

export const LOGO_CONCEPTS: LogoConceptMeta[] = [
  {
    id: 'folio',
    roman: 'I',
    name: 'Folio S',
    note: 'High-contrast serif monogram crowned by a fine gold rule and baseline period.',
  },
  {
    id: 'shirorekha',
    roman: 'II',
    name: 'Shirorekha Rule',
    note: 'Calligraphic headline bar bridging Indic and Latin typographic proportions with tracked caps.',
  },
  {
    id: 'axis',
    roman: 'III',
    name: 'Editorial Pillar',
    note: 'Refined serif S flanked by a thin warm-gold vertical rule, paired with lowercase editorial lettering.',
  },
];

export function SarvagyaMonogram({
  concept = 'folio',
  size = 32,
  tone = 'auto',
}: {
  concept?: LogoConceptId;
  size?: number;
  tone?: 'auto' | 'light' | 'dark';
}) {
  const inkClass =
    tone === 'light'
      ? 'text-[#141416]'
      : tone === 'dark'
        ? 'text-[#EDEDEF]'
        : 'text-[#141416] dark:text-[#EDEDEF]';
  const goldClass =
    tone === 'light'
      ? 'text-[#9A7432]'
      : tone === 'dark'
        ? 'text-[#C9A461]'
        : 'text-[#9A7432] dark:text-[#C9A461]';

  if (concept === 'shirorekha') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-hidden="true"
      >
        {/* Top shirorekha headline bar */}
        <line x1="6" y1="10" x2="34" y2="10" stroke="currentColor" strokeWidth="1.75" className={goldClass} />
        {/* Delicate left descending pillar */}
        <line x1="12" y1="10" x2="12" y2="29" stroke="currentColor" strokeWidth="1.4" className={inkClass} />
        {/* Flowing calligraphic serif curve */}
        <path
          d="M12 19.5C15.5 14 25.5 13 27.5 17.5C29.2 21.3 22 23.2 21 26.2C20.2 28.5 23.8 30.8 29.5 29"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          className={inkClass}
        />
        {/* Quiet lower serif terminal */}
        <circle cx="30" cy="28.7" r="1.6" fill="currentColor" className={goldClass} />
        {/* Subtle bottom balance tick */}
        <line x1="9" y1="29" x2="15" y2="29" stroke="currentColor" strokeWidth="1.25" className={inkClass} />
      </svg>
    );
  }

  if (concept === 'axis') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-hidden="true"
      >
        {/* Left warm-gold editorial margin pillar (does not cross the S) */}
        <line x1="8" y1="8.5" x2="8" y2="31.5" stroke="currentColor" strokeWidth="1.6" className={goldClass} />
        {/* Sculptural geometric-serif S shifted cleanly right */}
        <path
          d="M29.5 12.6C27.9 10.2 25.1 9 21.8 9C17.8 9 14.9 11.4 14.9 14.7C14.9 18 17.8 19.4 22.4 20.4C26.9 21.3 30 22.9 30 26.5C30 29.8 26.8 32 22.2 32C18.5 32 15.6 30.6 14 28.1"
          stroke="currentColor"
          strokeWidth="2.3"
          strokeLinecap="square"
          className={inkClass}
        />
        {/* Delicate horizontal footer rule tying pillar to letterform */}
        <line x1="6.2" y1="31.5" x2="10.2" y2="31.5" stroke="currentColor" strokeWidth="1.2" className={goldClass} />
        <line x1="6.2" y1="8.5" x2="10.2" y2="8.5" stroke="currentColor" strokeWidth="1.2" className={goldClass} />
      </svg>
    );
  }

  // Default: Concept I — Folio S
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0"
      aria-hidden="true"
    >
      {/* Fine gold top crown rule */}
      <line x1="11" y1="6.5" x2="29" y2="6.5" stroke="currentColor" strokeWidth="1.25" className={goldClass} />
      {/* Architectural high-contrast serif S */}
      <path
        d="M26.8 13.6C25.3 11.3 22.7 10.2 19.6 10.2C15.4 10.2 12.6 12.5 12.6 15.6C12.6 18.8 15.3 20.1 20.1 21.1C24.7 22 27.6 23.4 27.6 26.8C27.6 30.3 24.4 32.8 19.7 32.8C16.1 32.8 13.2 31.4 11.6 28.9"
        stroke="currentColor"
        strokeWidth="2.35"
        strokeLinecap="round"
        className={inkClass}
      />
      {/* Upper serif flick */}
      <line x1="26.8" y1="10.4" x2="26.8" y2="14.2" stroke="currentColor" strokeWidth="1.4" className={inkClass} />
      {/* Lower serif flick */}
      <line x1="11.6" y1="28.3" x2="11.6" y2="32.2" stroke="currentColor" strokeWidth="1.4" className={inkClass} />
      {/* Warm gold editorial baseline period */}
      <circle cx="31.5" cy="31.4" r="1.8" fill="currentColor" className={goldClass} />
    </svg>
  );
}

export function SarvagyaWordmark({
  concept = 'folio',
  size = 'md',
  tone = 'auto',
}: {
  concept?: LogoConceptId;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  tone?: 'auto' | 'light' | 'dark';
}) {
  const iconSizes = { sm: 24, md: 30, lg: 42, xl: 52 };
  const inkClass =
    tone === 'light'
      ? 'text-[#141416]'
      : tone === 'dark'
        ? 'text-[#EDEDEF]'
        : 'text-[#141416] dark:text-[#EDEDEF]';
  const goldClass =
    tone === 'light'
      ? 'text-[#9A7432]'
      : tone === 'dark'
        ? 'text-[#C9A461]'
        : 'text-[#9A7432] dark:text-[#C9A461]';

  if (concept === 'shirorekha') {
    const textSize = {
      sm: 'text-[15px] tracking-[0.22em]',
      md: 'text-[18px] tracking-[0.24em]',
      lg: 'text-[28px] tracking-[0.24em]',
      xl: 'text-[38px] tracking-[0.24em]',
    }[size];
    return (
      <span className="inline-flex items-center gap-2.5 select-none">
        <SarvagyaMonogram concept="shirorekha" size={iconSizes[size]} tone={tone} />
        <span className={`font-serif font-medium uppercase leading-none ${textSize} ${inkClass}`}>
          Sarvagya
        </span>
      </span>
    );
  }

  if (concept === 'axis') {
    const textSize = {
      sm: 'text-[19px] tracking-[-0.02em]',
      md: 'text-[23px] tracking-[-0.025em]',
      lg: 'text-[36px] tracking-[-0.03em]',
      xl: 'text-[48px] tracking-[-0.03em]',
    }[size];
    return (
      <span className="inline-flex items-center gap-2.5 select-none">
        <SarvagyaMonogram concept="axis" size={iconSizes[size]} tone={tone} />
        <span className={`font-serif font-normal lowercase leading-none ${textSize} ${inkClass}`}>
          sarvagya<span className={goldClass}>.</span>
        </span>
      </span>
    );
  }

  const textSize = {
    sm: 'text-[19px] tracking-[-0.015em]',
    md: 'text-[22px] tracking-[-0.015em]',
    lg: 'text-[36px] tracking-[-0.02em]',
    xl: 'text-[48px] tracking-[-0.02em]',
  }[size];
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <SarvagyaMonogram concept="folio" size={iconSizes[size]} tone={tone} />
      <span className={`font-serif font-medium leading-none ${textSize} ${inkClass}`}>
        Sarvagya
      </span>
    </span>
  );
}

export function LogoConceptsPage({
  activeConcept,
  onPreviewConcept,
  onBackHome,
}: {
  activeConcept: LogoConceptId;
  onPreviewConcept: (id: LogoConceptId) => void;
  onBackHome: () => void;
}) {
  return (
    <main className="mx-auto max-w-5xl px-4 sm:px-6 py-12 sm:py-16 animate-fade-up">
      <div className="max-w-2xl pb-10 border-b border-[#E5E2DC] dark:border-[#242428]">
        <p className="text-[11px] uppercase tracking-[0.18em] text-[#9A7432] dark:text-[#C9A461] font-medium mb-3">
          Identity Review
        </p>
        <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-[-0.02em] text-[#141416] dark:text-[#EDEDEF]">
          Three logo concepts for Sarvagya
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#5C5A55] dark:text-[#9E9DA3]">
          Hand-refined SVG letterforms and monograms in deep ink and warm gold — without sparkles,
          stars, globes, magnifying glasses, or gradients. Click any specimen to preview it live
          across the site, and let me know which one to lock in as the permanent favicon and app
          icon.
        </p>
      </div>

      <div className="divide-y divide-[#E5E2DC] dark:divide-[#242428]">
        {LOGO_CONCEPTS.map((c) => {
          const isSelected = activeConcept === c.id;
          return (
            <section
              key={c.id}
              className="py-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
            >
              <div className="lg:col-span-4 space-y-2.5">
                <div className="flex items-baseline gap-2.5">
                  <span className="font-serif text-sm text-[#9A7432] dark:text-[#C9A461]">
                    {c.roman}.
                  </span>
                  <h2 className="font-serif text-2xl font-normal text-[#141416] dark:text-[#EDEDEF]">
                    {c.name}
                  </h2>
                </div>
                <p className="text-[14px] leading-relaxed text-[#5C5A55] dark:text-[#9E9DA3]">
                  {c.note}
                </p>
                <div className="pt-2 flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => onPreviewConcept(c.id)}
                    className={`inline-flex items-center gap-2 px-4 py-2 text-[13px] font-medium border transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[#9A7432] dark:border-[#C9A461] text-[#9A7432] dark:text-[#C9A461] bg-transparent'
                        : 'border-[#141416] dark:border-[#EDEDEF] text-[#141416] dark:text-[#EDEDEF] hover:border-[#9A7432] hover:text-[#9A7432] dark:hover:border-[#C9A461] dark:hover:text-[#C9A461]'
                    }`}
                  >
                    {isSelected && <Check className="w-3.5 h-3.5" />}
                    {isSelected ? 'Previewing live' : 'Preview this mark'}
                  </button>
                  <div className="flex items-center gap-2" title="Favicon scale (16px and 32px)">
                    <span className="w-8 h-8 rounded-md bg-[#FAF9F6] border border-[#E5E2DC] flex items-center justify-center">
                      <SarvagyaMonogram concept={c.id} size={22} tone="light" />
                    </span>
                    <span className="w-8 h-8 rounded-md bg-[#111113] border border-[#242428] flex items-center justify-center">
                      <SarvagyaMonogram concept={c.id} size={22} tone="dark" />
                    </span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="border border-[#E5E2DC] bg-[#FAF9F6] px-8 py-12 flex flex-col items-center justify-center gap-3">
                  <SarvagyaWordmark concept={c.id} size="lg" tone="light" />
                  <span className="text-[11px] uppercase tracking-[0.14em] text-[#5C5A55]">
                    Light paper
                  </span>
                </div>
                <div className="border border-[#242428] bg-[#0A0A0B] px-8 py-12 flex flex-col items-center justify-center gap-3">
                  <SarvagyaWordmark concept={c.id} size="lg" tone="dark" />
                  <span className="text-[11px] uppercase tracking-[0.14em] text-[#9E9DA3]">
                    Dark obsidian
                  </span>
                </div>
              </div>
            </section>
          );
        })}
      </div>

      <div className="pt-8 border-t border-[#E5E2DC] dark:border-[#242428] flex justify-end">
        <button
          type="button"
          onClick={onBackHome}
          className="text-[13px] font-medium text-[#141416] dark:text-[#EDEDEF] underline underline-offset-4 decoration-[#9A7432] dark:decoration-[#C9A461] cursor-pointer hover:opacity-75 transition-opacity"
        >
          Return to search
        </button>
      </div>
    </main>
  );
}

/**
 * Painel da marca na tela de entrada: a foto em mosaico tingida de azul Genus e um scanner
 * discreto (moldura com cantos e a linha limão que percorre o rosto). Só decoração: aria-hidden,
 * e com "reduzir movimento" a linha fica parada no meio da moldura.
 */
import Image from 'next/image';
import { BrandMark } from '@/components/shell/BrandMark';
import { COPY } from './copy';

const CORNERS = [
  'top-0 left-0 border-t-2 border-l-2 rounded-tl-lg',
  'top-0 right-0 border-t-2 border-r-2 rounded-tr-lg',
  'bottom-0 left-0 border-b-2 border-l-2 rounded-bl-lg',
  'bottom-0 right-0 border-b-2 border-r-2 rounded-br-lg',
] as const;

function Scanner() {
  return (
    <div aria-hidden className="pointer-events-none absolute top-[45%] left-1/2 aspect-[4/5] w-[46%] max-w-[340px] -translate-x-1/2 -translate-y-1/2">
      {CORNERS.map((c) => <span key={c} className={`absolute h-7 w-7 border-white/70 ${c}`} />)}

      {/* Ponto limão, o mesmo da marca: "lendo". */}
      <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-accent [animation:genus-scan-pulse_1.8s_ease-in-out_infinite] motion-reduce:[animation:none]" />

      <div className="absolute inset-x-3 inset-y-3">
        <div className="absolute inset-x-0 top-1/2 [animation:genus-scan_4.2s_cubic-bezier(0.45,0,0.55,1)_infinite] motion-reduce:[animation:none]">
          <div className="absolute inset-x-0 h-14 -translate-y-1/2 bg-[linear-gradient(to_bottom,transparent,rgb(219_255_0/0.10),transparent)]" />
          <div className="absolute inset-x-0 h-px -translate-y-1/2 bg-[linear-gradient(to_right,transparent,var(--color-accent)_18%,var(--color-accent)_82%,transparent)] shadow-[0_0_12px_1px_rgb(219_255_0/0.55)]" />
        </div>
      </div>
    </div>
  );
}

export function FaceScanPanel() {
  return (
    <aside className="relative hidden overflow-hidden rounded-r-[40px] bg-brand-active text-white shadow-[6px_0_28px_-20px_rgb(219_255_0/0.6)] lg:block">
      <Image
        src="/login/rosto.avif"
        alt=""
        fill
        priority
        sizes="(min-width: 1024px) 46vw, 0px"
        className="object-cover object-[52%_68%] brightness-110 contrast-125 grayscale"
      />
      {/* Tinge a foto com o azul da marca e escurece as bordas para o texto ficar legível. */}
      <div aria-hidden className="absolute inset-0 bg-[#2a5a94] mix-blend-color" />
      <div aria-hidden className="absolute inset-0 bg-brand/45 mix-blend-multiply" />
      <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,transparent_25%,rgb(8_26_51/0.7)_80%)]" />
      <div aria-hidden className="absolute inset-0 bg-[linear-gradient(to_bottom,rgb(8_26_51/0.7),transparent_22%,transparent_70%,rgb(5_16_33/0.95))]" />

      <Scanner />

      <div className="relative flex h-full flex-col justify-between p-12">
        <div className="flex items-center gap-3">
          <BrandMark className="ring-1 ring-white/25" />
          <span className="text-2xl font-bold tracking-[-0.03em]">Genus</span>
        </div>
        <p className="m-0 flex items-center gap-2.5 text-sm text-white/80">
          <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-accent" />
          {COPY.brandFooter}
        </p>
      </div>
    </aside>
  );
}

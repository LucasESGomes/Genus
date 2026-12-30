/**
 * Painel da marca na tela de entrada: o rosto integrado ao azul Genus, sem quadro nem contorno.
 * O fundo da foto some por máscara de luminância, então o rosto fica direto sobre o azul. Só decoração: aria-hidden.
 */
import type { CSSProperties } from 'react';
import Image from 'next/image';
import { BrandMark } from '@/components/shell/BrandMark';
import { COPY } from './copy';

const PHOTO_LAYER = 'url(/login/rosto.avif)';
/**
 * A própria foto vira máscara de luminância, em duas camadas que se cruzam (interseção): o fundo
 * escuro (~14% de luminância) fica praticamente transparente, e o rosto (claro) continua visível
 * sobre o azul do painel, sem retângulo.
 */
const PHOTO_MASK: CSSProperties = {
  maskImage: `${PHOTO_LAYER}, ${PHOTO_LAYER}`,
  WebkitMaskImage: `${PHOTO_LAYER}, ${PHOTO_LAYER}`,
  maskMode: 'luminance, luminance',
  maskSize: 'contain, contain',
  WebkitMaskSize: 'contain, contain',
  maskRepeat: 'no-repeat, no-repeat',
  WebkitMaskRepeat: 'no-repeat, no-repeat',
  maskPosition: 'center, center',
  WebkitMaskPosition: 'center, center',
  maskComposite: 'intersect',
  WebkitMaskComposite: 'source-in',
} as CSSProperties;

export function FaceScanPanel() {
  return (
    <aside className="relative hidden overflow-hidden rounded-r-[40px] bg-brand-active text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
      <div className="relative z-10 flex items-center gap-3">
        <BrandMark className="ring-1 ring-white/25" />
        <span className="text-2xl font-bold tracking-[-0.03em]">Genus</span>
      </div>

      <div aria-hidden className="absolute inset-x-0 top-[8%] bottom-[10%]">
        <Image
          src="/login/rosto.avif"
          alt=""
          fill
          priority
          sizes="(min-width: 1024px) 46vw, 0px"
          className="object-contain object-center grayscale brightness-125"
          style={PHOTO_MASK}
        />
      </div>

      <p className="relative z-10 m-0 flex items-center gap-2.5 text-sm text-white/80">
        <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-accent" />
        {COPY.brandFooter}
      </p>
    </aside>
  );
}

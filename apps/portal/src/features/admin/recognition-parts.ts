/** Rótulos e formatos das telas de reconhecimento do painel da operação. */
import type { RecognitionOutcome, RecognitionStage } from '@/lib/api/super-admin-contracts';
import type { LabelTone } from '@/lib/labels';

export const OUTCOME_LABEL: Record<RecognitionOutcome, string> = {
  identificado: 'Identificado',
  nao_reconhecido: 'Não reconhecido',
  vivacidade_reprovada: 'Vivacidade reprovada',
  sem_rosto: 'Sem rosto na imagem',
  varios_rostos: 'Vários rostos',
  sem_candidatos: 'Sem candidatos cadastrados',
  candidatos_demais: 'Candidatos acima do limite',
  engine_indisponivel: 'Engine indisponível',
  engine_degradada: 'Engine degradada',
  erro_integridade: 'Erro de integridade',
  erro: 'Erro',
};

export const OUTCOME_TONE: Record<RecognitionOutcome, LabelTone> = {
  identificado: 'good',
  nao_reconhecido: 'warn',
  vivacidade_reprovada: 'warn',
  sem_rosto: 'warn',
  varios_rostos: 'warn',
  sem_candidatos: 'warn',
  candidatos_demais: 'danger',
  engine_indisponivel: 'danger',
  engine_degradada: 'danger',
  erro_integridade: 'danger',
  erro: 'danger',
};

export const STAGE_LABEL: Record<RecognitionStage, string> = {
  total: 'Total no servidor',
  validation: 'Validação da requisição',
  candidates: 'Busca dos candidatos no banco',
  engineQueue: 'Fila para a engine',
  engineRoundTrip: 'Chamada à engine (ida e volta)',
  engine: 'Processamento na engine',
  dek: 'Engine: abrir a chave da empresa',
  candidatesParse: 'Engine: ler a lista de candidatos',
  imageDecode: 'Engine: decodificar a imagem',
  detection: 'Engine: detectar o rosto e gerar o vetor',
  liveness: 'Engine: prova de vivacidade',
  hsv: 'Engine: análise de tela (cor)',
  embedding: 'Engine: normalizar o vetor',
  cacheLookup: 'Engine: consultar o cache',
  decrypt: 'Engine: descriptografar candidatos',
  comparison: 'Engine: comparar',
  dbInsert: 'Gravação da batida',
};

/** "58,7 ms"; abaixo de 1 ms mantém duas casas. */
export function formatMs(v: number | null): string {
  if (v === null) return '—';
  return `${v.toLocaleString('pt-BR', { maximumFractionDigits: v < 10 ? 2 : 1 })} ms`;
}

export const formatDecimal = (v: number | null, digits = 2): string =>
  v === null ? '—' : v.toLocaleString('pt-BR', { maximumFractionDigits: digits });

export const formatPercent = (v: number | null): string =>
  v === null ? '—' : v.toLocaleString('pt-BR', { style: 'percent', maximumFractionDigits: 1 });

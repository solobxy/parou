// Documentos privados da administração (ver src/server/documentosPrivados.ts)
import { cabecalhosAdmin } from '../utils/admin';

export interface ResumoDocumento { id: string; titulo: string; subtitulo?: string }
export interface ItemLista {
  nome: string; sub?: string; etiqueta?: { texto: string; tom: 'bom' | 'neutro' }; direita?: { valor: string; rotulo?: string };
  ordem: Record<string, number | string>; resumo?: string;
  detalhes?: { titulo: string; linhas: Array<{ titulo: string; sub?: string; texto: string; nota?: string }>; mais?: number };
}
export interface Serie { nome: string; pontos: Array<[number, number]>; destaque?: boolean; tracejado?: boolean }
export type Bloco =
  | { tipo: 'destaque'; titulo: string; texto: string }
  | { tipo: 'numeros'; itens: Array<{ valor: string; rotulo: string; nota?: string }> }
  | { tipo: 'curva'; titulo: string; nota?: string; eixo: string; referencia?: { y: number; rotulo: string }; min: number; max: number; series: Serie[] }
  | { tipo: 'lista'; titulo: string; nota?: string; pesquisa: string; vazio: string; ordens: Array<{ id: string; nome: string }>; itens: ItemLista[] }
  | { tipo: 'perguntas'; titulo: string; itens: Array<{ p: string; r: string }> };
export interface DocumentoPrivado { id: string; titulo: string; subtitulo?: string; aviso?: string; blocos: Bloco[] }

async function pedir<T>(caminho: string): Promise<T> {
  const r = await fetch(`/api/comunidade/admin/documentos${caminho}`, { headers: cabecalhosAdmin(), credentials: 'same-origin', cache: 'no-store' });
  if (r.status === 403) throw new Error('Esta conta não tem acesso aos documentos.');
  if (r.status === 404) throw new Error('Este documento já não existe.');
  if (!r.ok) throw new Error('Não foi possível abrir o documento.');
  return (await r.json()) as T;
}
export const fetchDocumentos = () => pedir<{ documentos: ResumoDocumento[] }>('').then((r) => r.documentos);
export const fetchDocumento = (id: string) => pedir<DocumentoPrivado>(`/${encodeURIComponent(id)}`);

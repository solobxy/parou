// Documentos privados no painel de estatísticas (só administração): estudos ainda por publicar. O texto vem do servidor em
// blocos; aqui só se sabe desenhá-los, para nada do conteúdo ficar no código, que é público.
import React, { useEffect, useId, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, FileText, Lock, Search } from 'lucide-react';
import { Folha } from './Folha';
import { fetchDocumento, fetchDocumentos, type Bloco, type DocumentoPrivado, type ItemLista, type ResumoDocumento } from '../services/documentosPrivados';
import { filtrarOrdenar } from '../utils/listaDocumento';

const cartao = 'rounded-[16px] border border-[#E6E6E3] bg-[#FFFFFF] p-4';
const PASSO = 20;

/** Documento pedido no endereço (parou.pt/?documento=nome). Lê-se uma vez e sai do endereço. */
function documentoPedido(): string | null {
  try {
    const url = new URL(window.location.href);
    const d = url.searchParams.get('documento');
    if (d) { url.searchParams.delete('documento'); window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash); }
    return d;
  } catch { return null; }
}

export const DocumentosPrivados: React.FC = () => {
  const [lista, setLista] = useState<ResumoDocumento[]>([]);
  const [aberto, setAberto] = useState<string | null>(null);
  // Só depois de o painel estar aberto: duas folhas a abrir ao mesmo tempo baralhavam o botão de voltar e esta fechava-se
  useEffect(() => {
    const d = documentoPedido();
    if (!d) return;
    const espera = setTimeout(() => setAberto(d), 400);
    return () => clearTimeout(espera);
  }, []);
  useEffect(() => { let vivo = true; fetchDocumentos().then((l) => { if (vivo) setLista(l); }).catch(() => { /* sem documentos não se mostra nada */ }); return () => { vivo = false; }; }, []);
  return (
    <>
      {lista.length > 0 && (
        <section data-teste="documentos-privados">
          <h3 className="text-[17px] font-bold text-[#111111]">Documentos privados</h3>
          <ul className="mt-2 space-y-2">
            {lista.map((d) => (
              <li key={d.id}>
                <button type="button" onClick={() => setAberto(d.id)} className="w-full min-h-[56px] rounded-[16px] border border-[#E6E6E3] bg-[#FFFFFF] hover:bg-[#F4F4F2] px-4 py-3 flex items-center gap-3 text-left cursor-pointer">
                  <FileText className="w-5 h-5 shrink-0 text-[#111111]" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold leading-snug text-[#111111]">{d.titulo}</span>
                    {d.subtitulo && <span className="block text-[13px] leading-snug text-[#5C5C5C]">{d.subtitulo}</span>}
                  </span>
                  <ChevronRight className="w-5 h-5 shrink-0 text-[#5C5C5C]" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {aberto && <Documento id={aberto} onFechar={() => setAberto(null)} />}
    </>
  );
};

const Documento: React.FC<{ id: string; onFechar: () => void }> = ({ id, onFechar }) => {
  const [doc, setDoc] = useState<DocumentoPrivado | null>(null);
  const [erro, setErro] = useState('');
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    let vivo = true; setErro('');
    fetchDocumento(id).then((d) => { if (vivo) setDoc(d); }).catch((e) => { if (vivo) setErro(e instanceof Error ? e.message : 'Não foi possível abrir o documento.'); });
    return () => { vivo = false; };
  }, [id, tentativa]);
  return (
    <Folha aberta titulo={doc?.titulo || 'Documento'} onFechar={onFechar} largura="larga">
      <div className="space-y-4 pt-3 pb-4" data-teste="documento-privado">
        {!doc && !erro && <p className="text-[14px] text-[#5C5C5C]" aria-live="polite">A carregar…</p>}
        {erro && (
          <div role="alert" className="rounded-[12px] border border-[#F2B8B2] bg-[#FDECEA] px-3 py-2.5 text-[14px] text-[#9F1D14]">
            {erro} <button type="button" onClick={() => setTentativa((n) => n + 1)} className="min-h-[32px] font-semibold underline cursor-pointer">Tentar outra vez</button>
          </div>
        )}
        {doc && (
          <>
            {(doc.aviso || doc.subtitulo) && (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-[#5C5C5C]">
                {doc.aviso && <span className="inline-flex items-center gap-1.5 font-semibold text-[#111111]"><Lock className="w-3.5 h-3.5" aria-hidden="true" />{doc.aviso}</span>}
                {doc.subtitulo && <span>{doc.subtitulo}</span>}
              </p>
            )}
            {doc.blocos.map((b, i) => <BlocoVista key={i} b={b} />)}
          </>
        )}
      </div>
    </Folha>
  );
};

const BlocoVista: React.FC<{ b: Bloco }> = ({ b }) => {
  if (b.tipo === 'destaque') return (
    <header>
      <h3 className="text-[24px] sm:text-[28px] leading-[1.15] font-bold text-[#111111] [text-wrap:balance]">{b.titulo}</h3>
      <p className="mt-2 max-w-[62ch] text-[16px] leading-relaxed text-[#333333]">{b.texto}</p>
    </header>
  );
  if (b.tipo === 'numeros') return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {b.itens.map((n) => (
        <div key={n.rotulo} className={cartao}>
          <dd className="font-condensada text-[34px] leading-none font-bold tabular-nums text-[#111111]">{n.valor}</dd>
          <dt className="mt-1.5 text-[15px] font-semibold leading-snug text-[#111111]">{n.rotulo}</dt>
          {n.nota && <dd className="mt-0.5 text-[13px] leading-snug text-[#5C5C5C]">{n.nota}</dd>}
        </div>
      ))}
    </dl>
  );
  if (b.tipo === 'curva') return <Curva b={b} />;
  if (b.tipo === 'lista') return <Lista b={b} />;
  if (b.tipo === 'perguntas') return (
    <section className={cartao}>
      <h3 className="text-[17px] font-bold text-[#111111]">{b.titulo}</h3>
      <div className="mt-1 divide-y divide-[#E6E6E3]">
        {b.itens.map((q) => (
          <details key={q.p} className="group">
            <summary className="min-h-[48px] py-2.5 flex items-center justify-between gap-3 text-[15px] font-semibold text-[#111111] cursor-pointer list-none [&::-webkit-details-marker]:hidden">
              {q.p}<ChevronDown className="w-5 h-5 shrink-0 text-[#5C5C5C] transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            </summary>
            <p className="pb-3 max-w-[66ch] text-[15px] leading-relaxed text-[#333333]">{q.r}</p>
          </details>
        ))}
      </div>
    </section>
  );
  return null; // bloco de uma versão mais nova do documento
};

const Curva: React.FC<{ b: Extract<Bloco, { tipo: 'curva' }> }> = ({ b }) => {
  const id = useId();
  const xs = b.series[0]?.pontos.map((p) => p[0]) || [];
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const L = 360, A = 220, e = 34, d = 10, c = 12, f = 26;
  const x = (v: number) => e + ((v - x0) / (x1 - x0 || 1)) * (L - e - d);
  const y = (v: number) => c + ((b.max - v) / (b.max - b.min || 1)) * (A - c - f);
  const passos = [0, 1, 2, 3].map((i) => b.min + ((b.max - b.min) * i) / 3);
  const marcas = xs.filter((v) => v === 0 || v === x0 || v === x1 || v % 10 === 0);
  const hoje = (pontos: Array<[number, number]>) => pontos.find((p) => p[0] === 0)?.[1];
  return (
    <figure className={cartao}>
      <figcaption>
        <h3 id={id} className="text-[17px] leading-snug font-bold text-[#111111] [text-wrap:balance]">{b.titulo}</h3>
        {b.nota && <p className="mt-1 max-w-[62ch] text-[14px] leading-snug text-[#5C5C5C]">{b.nota}</p>}
      </figcaption>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[14px]">
        {b.series.map((s) => (
          <li key={s.nome} className={`inline-flex items-center gap-1.5 ${s.destaque ? 'font-bold text-[#C2410C]' : 'text-[#111111]'}`}>
            <svg width="22" height="8" aria-hidden="true" className={s.destaque ? 'text-[#C2410C]' : 'text-[#6B6B6B]'}><line x1="1" x2="21" y1="4" y2="4" stroke="currentColor" strokeWidth={s.destaque ? 4 : 2} strokeDasharray={s.tracejado ? '4 3' : undefined} /></svg>
            {s.nome} <span className="tabular-nums">{Math.round(hoje(s.pontos) ?? 0)}</span>
          </li>
        ))}
      </ul>
      <svg viewBox={`0 0 ${L} ${A}`} className="mt-2 w-full h-auto max-w-[640px]" role="img" aria-labelledby={id} fontSize="11">
        <g className="text-[#6B6B6B]" opacity="0.25">{passos.map((v) => <line key={v} x1={e} x2={L - d} y1={y(v)} y2={y(v)} stroke="currentColor" />)}</g>
        <g className="text-[#5C5C5C]">
          {passos.map((v) => <text key={v} x={e - 6} y={y(v) + 4} textAnchor="end" fill="currentColor">{Math.round(v)}</text>)}
          {marcas.map((v) => <text key={v} x={x(v)} y={A - 8} textAnchor={v === x1 ? 'end' : 'middle'} fill="currentColor">{v > 0 ? `+${v}` : String(v).replace('-', '−')}</text>)}
          <line x1={x(0)} x2={x(0)} y1={c} y2={A - f} stroke="currentColor" strokeWidth="1" opacity="0.5" />
          {b.referencia && <>
            <line x1={e} x2={L - d} y1={y(b.referencia.y)} y2={y(b.referencia.y)} stroke="currentColor" strokeDasharray="3 3" />
            <text x={L - d} y={y(b.referencia.y) + 14} textAnchor="end" fill="currentColor">{b.referencia.rotulo}</text>
          </>}
        </g>
        {b.series.map((s) => (
          <g key={s.nome} className={s.destaque ? 'text-[#C2410C]' : 'text-[#6B6B6B]'}>
            <polyline points={s.pontos.map(([a, v]) => `${x(a)},${y(v)}`).join(' ')} fill="none" stroke="currentColor" strokeWidth={s.destaque ? 3.5 : 1.8} strokeDasharray={s.tracejado ? '5 4' : undefined} strokeLinejoin="round" strokeLinecap="round" />
            {hoje(s.pontos) !== undefined && <circle cx={x(0)} cy={y(hoje(s.pontos)!)} r={s.destaque ? 5 : 3} fill="currentColor" />}
          </g>
        ))}
      </svg>
      <p className="mt-1 text-[13px] text-[#5C5C5C]">{b.eixo}</p>
    </figure>
  );
};

const Lista: React.FC<{ b: Extract<Bloco, { tipo: 'lista' }> }> = ({ b }) => {
  const [pesquisa, setPesquisa] = useState('');
  const [ordem, setOrdem] = useState(b.ordens[0]?.id || '');
  const [quantos, setQuantos] = useState(PASSO);
  const itens = useMemo(() => filtrarOrdenar(b.itens, pesquisa, ordem), [b.itens, pesquisa, ordem]);
  return (
    <section data-teste="documento-lista">
      <h3 className="text-[20px] font-bold text-[#111111]">{b.titulo}</h3>
      {b.nota && <p className="mt-1 max-w-[62ch] text-[14px] leading-snug text-[#5C5C5C]">{b.nota}</p>}
      <label className="mt-3 h-12 px-3.5 rounded-[12px] border border-[#8A8A85] bg-[#FFFFFF] flex items-center gap-2.5 focus-within:border-[#111111]">
        <Search className="w-5 h-5 shrink-0 text-[#5C5C5C]" aria-hidden="true" />
        <span className="sr-only">{b.pesquisa}</span>
        <input type="search" value={pesquisa} onChange={(ev) => { setPesquisa(ev.target.value); setQuantos(PASSO); }} placeholder={b.pesquisa} autoComplete="off" className="min-w-0 flex-1 h-full bg-transparent text-[16px] text-[#111111] placeholder:text-[#5C5C5C] outline-none" />
      </label>
      <div className="mt-2.5 flex flex-wrap gap-2" role="group" aria-label="Ordenar">
        {b.ordens.map((o) => (
          <button key={o.id} type="button" aria-pressed={ordem === o.id} onClick={() => { setOrdem(o.id); setQuantos(PASSO); }}
            className={`h-10 px-3.5 rounded-full text-[14px] font-semibold border cursor-pointer ${ordem === o.id ? 'bg-[#111111] text-[#FFFFFF] border-[#111111]' : 'bg-[#FFFFFF] text-[#111111] border-[#E6E6E3]'}`}>
            {o.nome}
          </button>
        ))}
      </div>
      {itens.length === 0 && <p className="mt-4 text-[15px] text-[#5C5C5C]" aria-live="polite">{b.vazio}</p>}
      <ul className="mt-3 space-y-2">{itens.slice(0, quantos).map((i) => <Item key={i.nome + (i.sub || '')} i={i} />)}</ul>
      {itens.length > quantos && (
        <button type="button" onClick={() => setQuantos((n) => n + PASSO)} className="mt-3 w-full h-12 rounded-[12px] border border-[#E6E6E3] bg-[#F4F4F2] text-[15px] font-semibold text-[#111111] cursor-pointer">
          Mostrar mais ({itens.length - quantos})
        </button>
      )}
    </section>
  );
};

const Item: React.FC<{ i: ItemLista }> = ({ i }) => (
  <li>
    <details className="group rounded-[16px] border border-[#E6E6E3] bg-[#FFFFFF]">
      <summary className="min-h-[72px] px-4 py-3 flex items-center gap-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block text-[16px] font-bold leading-snug text-[#111111]">{i.nome}</span>
          {i.sub && i.sub !== i.nome && <span className="block text-[13px] leading-snug text-[#5C5C5C]">{i.sub}</span>}
          {i.etiqueta?.tom === 'bom' && <span className="mt-1 inline-block rounded-full bg-[#E3F4E8] px-2 py-0.5 text-[12px] font-semibold text-[#14693A]">{i.etiqueta.texto}</span>}
        </span>
        {i.direita && (
          <span className="shrink-0 text-right">
            <span className="block font-condensada text-[24px] leading-none font-bold tabular-nums text-[#111111]">{i.direita.valor}</span>
            {i.direita.rotulo && <span className="mt-1 block text-[12px] leading-tight text-[#5C5C5C]">{i.direita.rotulo}</span>}
          </span>
        )}
        <ChevronDown className="w-5 h-5 shrink-0 text-[#5C5C5C] transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <div className="px-4 pb-4 border-t border-[#E6E6E3] pt-3">
        {i.etiqueta?.tom === 'neutro' && <p className="text-[14px] font-semibold text-[#111111]">{i.etiqueta.texto}</p>}
        {i.resumo && <p className="text-[14px] leading-snug text-[#5C5C5C]">{i.resumo}</p>}
        {i.detalhes && (
          <>
            <h4 className="mt-3 text-[15px] font-bold leading-snug text-[#111111]">{i.detalhes.titulo}</h4>
            <ul className="divide-y divide-[#E6E6E3]">
              {i.detalhes.linhas.map((l, n) => (
                <li key={n} className="py-2.5">
                  <p className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 text-[14px] font-semibold leading-snug text-[#111111]">{l.titulo}</span>
                    {l.nota && <span className="shrink-0 text-[13px] tabular-nums text-[#5C5C5C]">{l.nota}</span>}
                  </p>
                  {l.sub && <p className="text-[13px] leading-snug text-[#5C5C5C]">{l.sub}</p>}
                  <p className="mt-1 text-[14px] leading-snug text-[#333333]">{l.texto}</p>
                </li>
              ))}
            </ul>
            {!!i.detalhes.mais && <p className="text-[13px] text-[#5C5C5C]">E mais {i.detalhes.mais} {i.detalhes.mais === 1 ? 'caso' : 'casos'}.</p>}
          </>
        )}
      </div>
    </details>
  </li>
);

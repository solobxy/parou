#!/usr/bin/env python3
"""Gera o CSS e o HTML da animação de abertura e põe-nos no index.html (entre as marcas abertura:css e abertura:html).
Uso: python3 scripts/abertura.py     (precisa de fonttools e brotli: o nome sai da letra da marca, já em desenho)

O ponto percorre o P e pára no sítio dele: é o nome da app. Tudo em transform e opacity, para o telemóvel tratar da animação
mesmo com o JavaScript a arrancar. Cada elemento leva UMA animação: com duas na mesma propriedade o Chrome fá-las na linha do
JavaScript e o ponto ficava preso enquanto a app arrancava (por isso a primeira volta e as seguintes têm elementos próprios).
O traço por andar está tapado por peças da cor do quadrado que encolhem à passagem do ponto."""
import math, re, pathlib
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen

RAIZ = pathlib.Path(__file__).resolve().parent.parent
LADO = 192; U = LADO / 100                      # o Android mostra o ícone a 192 px antes de a página abrir
PRIMEIRA = (1500, 130, 360, 940)                # duração, quando o ponto sai do sítio, quando começa a andar, quando pára (ms)
VOLTAS = (1500, 20, 300, 900)                   # as seguintes, enquanto a app não está pronta
NOME = 470, 48                                  # quando entra a primeira letra e de quanto em quanto entram as outras

px = lambda v: ('%.1f' % (v * U)).rstrip('0').rstrip('.') + 'px'
V = [(34, 75), (34, 25), (56, 25), (66, 35), (66, 57), (49, 57)]   # vértices do percurso (unidades do logótipo)
L = [math.dist(a, b) for a, b in zip(V, V[1:])]
AC = [sum(L[:i]) / sum(L) for i in range(6)]
EAS = ['cubic-bezier(.45,0,.8,.8)', 'linear', 'linear', 'linear', 'cubic-bezier(.2,.4,.3,1)', '']
tr = lambda p, s='': f"translate({px(p[0] - 49)},{px(p[1] - 57)}){s}"

def corrida(n, dur, volta, a, b):
    P = lambda ms: ('%.2f' % (ms / dur * 100)).rstrip('0').rstrip('.') + '%'
    t = [a + (b - a) * x for x in AC]
    f = lambda e: f";animation-timing-function:{e}" if e else ''
    k = [f"0%,{P(volta)}{{transform:none{f('ease-in')}}}", f"{P(volta + 110)}{{transform:scale(0){f('step-end')}}}",
         f"{P(volta + 111)}{{transform:{tr(V[0], ' scale(0)')}{f('cubic-bezier(.3,1.5,.6,1)')}}}"]
    k += [f"{P(x)}{{transform:{tr(V[i]) if i < 5 else 'none'}{f(EAS[i])}}}" for i, x in enumerate(t)]
    out = [f"@keyframes {n}p{{{''.join(k)}100%{{transform:none}}}}",
           f"@keyframes {n}g{{0%,{P(volta)}{{opacity:0}}{P(volta + 130)},100%{{opacity:.8}}}}",
           f"@keyframes {n}a{{0%,{P(b - 10)}{{opacity:0;transform:none}}{P(b)}{{opacity:.7;transform:none{f('cubic-bezier(.1,.7,.3,1)')}}}{P(b + 440)},100%{{opacity:0;transform:scale(4.2)}}}}"]
    for i, z in enumerate(['transform:scaleY(0)', 'transform:scaleX(0)', 'opacity:0', 'transform:scaleY(0)', 'transform:scaleX(0)']):
        ini = 'opacity:1' if z.startswith('o') else 'transform:none'
        out.append(f"@keyframes {n}{i + 1}{{0%,{P(t[i])}{{{ini}{f(EAS[i])}}}{P(t[i + 1])},100%{{{z}}}}}")
    return ''.join(out)

# as peças que tapam o traço sobrepõem-se 1 px umas às outras (sem isso via-se um risco claro nas juntas)
def caixa(x0, y0, x1, y1, a=0, b=0, c=0, d=0): return f"left:{x0 * U - a:.1f}px;top:{y0 * U - b:.1f}px;width:{(x1 - x0) * U + a + c:.1f}px;height:{(y1 - y0) * U + b + d:.1f}px"
PECAS = [(caixa(29, 30, 39, 80, 1, 1, 1, 1), '50% 0'), (caixa(29, 20, 57, 30, 1, 1, 1, 0), '100% 50%'),
         (caixa(53, 20, 71, 38, 0, 1, 1, 0) + ';clip-path:polygon(14% -1%,34% -1%,101% 70%,101% 101%,42% 101%,3% 57%,14% 57%)', '50% 50%'),
         (caixa(61, 37, 71, 52, 1, 0, 1, 1), '50% 100%'), (caixa(52, 52, 71, 62, 1, 0, 1, 1), '0 50%')]

def letras():
    f = TTFont(RAIZ / 'public/fontes/plusjakarta-800.woff2'); gs = f.getGlyphSet(); cm = f.getBestCmap(); s = 30 / f['OS/2'].sCapHeight
    out = ''
    for i, c in enumerate('PAROU'):
        g = gs[cm[ord(c)]]; b = BoundsPen(gs); g.draw(b); x0, _, x1, _ = b.bounds
        p = SVGPathPen(gs, ntos=lambda v: ('%.1f' % v).rstrip('0').rstrip('.')); g.draw(TransformPen(p, (s, 0, 0, -s, -x0 * s, 31)))
        w = f"{(x1 - x0) * s + .1:.1f}"
        out += f'<svg viewBox="0 0 {w} 32" width="{w}" height="32" style="animation-delay:{NOME[0] + i * NOME[1]}ms"><path d="{p.getCommands()}"/></svg>'
    return out

D1, D2 = PRIMEIRA[0], VOLTAS[0]
prim = lambda s: f"animation:ab{s} {D1}ms both"
volt = lambda s: f"animation:av{s} {D2}ms {D1}ms infinite both"
SAI = 'transition:transform .5s cubic-bezier(.62,0,.12,1)'
css = f'''#abertura{{position:fixed;inset:0;z-index:2147483000;overflow:hidden;contain:strict;touch-action:none;display:none}}
.a-abrir #abertura{{display:block}}
#ab-fundo{{position:absolute;inset:0;background:#fff}}
#ab-q{{position:absolute;left:50%;top:50%;width:{LADO}px;height:{LADO}px;margin:-{LADO // 2}px 0 0 -{LADO // 2}px;will-change:transform;{SAI}}}
#ab-q *{{position:absolute;display:block}}
#ab-sq,#ab-p,.ab-c{{inset:0}}
#ab-sq{{will-change:transform;animation:abcresce .4s cubic-bezier(.7,0,.2,1) .09s both}}
#ab-c1{{{prim('g')}}}#ab-c2{{{volt('g')}}}
.ab-c b{{background:#111}}
#ab-ponto,.ab-anel{{left:{44 * U:.1f}px;top:{52 * U:.1f}px;width:{10 * U:.1f}px;height:{10 * U:.1f}px;}}
#ab-ponto{{{prim('p')}}}#ab-ponto u{{inset:0;border-radius:50%;background:#FF6B1A;box-shadow:0 0 0 {3 * U:.1f}px #111;{volt('p')}}}
.ab-anel{{border:2px solid #FF6B1A;border-radius:50%;box-sizing:border-box;opacity:0;{prim('a')}}}.ab-anel+.ab-anel{{{volt('a')}}}
#ab-nome{{position:absolute;left:0;right:0;top:calc(50% + 92px);display:flex;justify-content:center;gap:7px;height:32px;overflow:hidden;transition:opacity .14s,transform .14s}}
#ab-nome svg{{display:block;fill:#fff;will-change:transform;animation:abletra .42s cubic-bezier(.2,.9,.25,1) both}}
@keyframes abcresce{{to{{transform:scale(var(--ab-s,12))}}}}
@keyframes abletra{{from{{transform:translateY(110%)}}to{{transform:none}}}}
{corrida('ab', *PRIMEIRA)}{corrida('av', *VOLTAS)}
''' + ''.join(f".ab-c b:nth-child({i + 1}){{transform-origin:{o};{prim(i + 1)}}}#ab-c2 b:nth-child({i + 1}){{{volt(i + 1)}}}" for i, (_, o) in enumerate(PECAS)) + f'''
.ab-sai #ab-fundo{{display:none}}.ab-sai #ab-nome{{opacity:0;transform:translateY(8px)}}
.ab-sai #ab-sq{{animation:none;{SAI}}}
.ab-esbate #abertura{{opacity:0;transition:opacity .22s}}
@media(prefers-reduced-motion:reduce){{#abertura *{{animation:none!important}}.ab-c,#ab-nome{{display:none!important}}}}'''
html = ('<div id="abertura" aria-hidden="true"><div id="ab-fundo"></div><div id="ab-q">'
        '<svg id="ab-sq" viewBox="0 0 100 100"><path d="M12 0H80L100 20V88Q100 100 88 100H12Q0 100 0 88V12Q0 0 12 0Z" fill="#111"/></svg>'
        '<svg id="ab-p" viewBox="0 0 100 100"><path d="M34 80V25H56L66 35V57H52" fill="none" stroke="#fff" stroke-width="10"/></svg>'
        + ''.join(f'<div class="ab-c" id="ab-c{n}">' + ''.join(f'<b style="{e}"></b>' for e, _ in PECAS) + '</div>' for n in (1, 2))
        + '<i class="ab-anel"></i><i class="ab-anel"></i><i id="ab-ponto"><u></u></i></div>'
        f'<div id="ab-nome">{letras()}</div></div>')

if __name__ == '__main__':
    f = RAIZ / 'index.html'; s = f.read_text()
    s, a = re.subn(r'/\*abertura:css\*/.*?/\*fim\*/', lambda _: '/*abertura:css*/' + css.replace('\n', '') + '/*fim*/', s, flags=re.S)
    s, b = re.subn(r'<!--abertura:html-->.*?<!--fim-->', lambda _: '<!--abertura:html-->' + html + '<!--fim-->', s, flags=re.S)
    assert a == 1 and b == 1, (a, b)
    f.write_text(s); print('index.html atualizado:', len(css), 'letras de CSS,', len(html), 'de HTML')

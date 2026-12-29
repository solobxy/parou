import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const raiz = resolve(import.meta.dirname, '..');
const ler = (caminho: string) => readFileSync(resolve(raiz, caminho), 'utf8');

describe('autocarros em direto no mapa', () => {
  it('a vista Perto continua a montar a camada de veículos com todos os autocarros do ecrã', () => {
    const perto = ler('src/components/PertoView.tsx');
    assert.match(perto, /import \{ VeiculosNoMapa \} from '\.\/VeiculosNoMapa'/);
    assert.match(perto, /<VeiculosNoMapa[\s\S]*todos=\{todosVeiculos\}/);
    assert.match(perto, /todosVeiculos:\s*true/);
  });

  it('os marcadores dos autocarros continuam visíveis e com as cores de marca', () => {
    const css = ler('src/index.css');
    assert.match(css, /\.parou-bus-icone\s*\{[^}]*background:\s*transparent/);
    assert.match(css, /\.bus-pin\s*\{[^}]*display:\s*flex/);
    assert.match(css, /\.bus-pin\s*\{[^}]*--bus-fundo:\s*#0072C6/);
    assert.match(css, /\.bus-pin--unir\s*\{[^}]*--bus-fundo:\s*#EAB308/);
    assert.match(css, /\.bus-pin--fertagus\s*\{[^}]*--bus-fundo:\s*#005AA9/);
    assert.match(css, /\.bus-pin--hf\s*\{[^}]*--bus-fundo:\s*#EAB308/);
    assert.match(css, /\.bus-pin--cp\s*\{[^}]*--bus-fundo:\s*#00843D/);
    assert.match(css, /\.bus-pin__num\s*\{[^}]*background:\s*var\(--bus-fundo\)/);
    assert.doesNotMatch(css, /\.bus-pin\s*\{[^}]*opacity:\s*0/);
    assert.doesNotMatch(css, /\.parou-bus-icone\s*\{[^}]*display:\s*none/);
    assert.doesNotMatch(css, /\.leaflet-marker-pane\s*\{[^}]*display:\s*none/);
  });

  it('o ícone do autocarro no mapa usa a classe visível parou-bus-icone', () => {
    const mapa = ler('src/components/VeiculosNoMapa.tsx');
    assert.match(mapa, /className:\s*'parou-bus-icone'/);
    assert.match(mapa, /bus-pin bus-pin--\$\{v\.op\}/);
    assert.match(mapa, /fetchVeiculos\(\{\s*origem:\s*'mapa'/);
  });
});

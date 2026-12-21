import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  expandirAbreviaturasPT,
  analisarMoradaPT,
  procurarCodigoPostalPT,
  geocodificarMoradaPT,
  _teste,
} from '../src/server/moradasPortugal.ts';

function jsonRes(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('expandirAbreviaturasPT', () => {
  it('expande tipos de via e títulos', () => {
    assert.equal(expandirAbreviaturasPT('R. de Santa Catarina'), 'Rua de Santa Catarina');
    assert.equal(expandirAbreviaturasPT('Av. da Boavista'), 'Avenida da Boavista');
    assert.equal(expandirAbreviaturasPT('Av da Boavista'), 'Avenida da Boavista');
    assert.equal(expandirAbreviaturasPT('Tv. de Cedofeita'), 'Travessa de Cedofeita');
    assert.equal(expandirAbreviaturasPT('Pct. Central'), 'Praceta Central');
    assert.equal(expandirAbreviaturasPT('Lg. do Carmo'), 'Largo do Carmo');
    assert.equal(expandirAbreviaturasPT('Pç. do Comércio'), 'Praça do Comércio');
    assert.equal(expandirAbreviaturasPT('Pr. do Comércio'), 'Praça do Comércio');
    assert.equal(expandirAbreviaturasPT('Estr. da Circunvalação'), 'Estrada da Circunvalação');
    assert.equal(expandirAbreviaturasPT('Al. dos Oceanos'), 'Alameda dos Oceanos');
    assert.equal(expandirAbreviaturasPT('Calç. da Estrela'), 'Calçada da Estrela');
    assert.equal(expandirAbreviaturasPT('Calc. da Estrela'), 'Calçada da Estrela');
    assert.equal(expandirAbreviaturasPT('Urb. Nova'), 'Urbanização Nova');
    assert.equal(expandirAbreviaturasPT('Bco. do Loureiro'), 'Beco do Loureiro');
    assert.equal(expandirAbreviaturasPT('Rot. da Boavista'), 'Rotunda da Boavista');
    assert.equal(expandirAbreviaturasPT('Cam. do Monte'), 'Caminho do Monte');
    assert.equal(expandirAbreviaturasPT('Dr. António José de Almeida'), 'Doutor António José de Almeida');
    assert.equal(expandirAbreviaturasPT('Dra. Laura Ayres'), 'Doutora Laura Ayres');
    assert.equal(expandirAbreviaturasPT('Eng. Duarte Pacheco'), 'Engenheiro Duarte Pacheco');
    assert.equal(expandirAbreviaturasPT('Prof. Hernâni Cidade'), 'Professor Hernâni Cidade');
    assert.equal(expandirAbreviaturasPT('Sta. Catarina'), 'Santa Catarina');
    assert.equal(expandirAbreviaturasPT('Sto. António'), 'Santo António');
    assert.equal(expandirAbreviaturasPT('S. João'), 'São João');
    assert.equal(expandirAbreviaturasPT('N. Sra. da Conceição'), 'Nossa Senhora da Conceição');
  });
});

describe('analisarMoradaPT', () => {
  it('protege ruas com nome de data e não as toma como número de porta', () => {
    const a = analisarMoradaPT('Avenida 25 de Abril 50, Lisboa');
    assert.equal(a.numero, '50');
    assert.match(a.rua, /25 de Abril/i);
    assert.equal(a.localidade, 'Lisboa');

    const b = analisarMoradaPT('Rua 5 de Outubro, Porto');
    assert.equal(b.numero, '');
    assert.match(b.rua, /5 de Outubro/i);

    const c = analisarMoradaPT('Rua 1º de Maio 12, Braga');
    assert.equal(c.numero, '12');
    assert.match(c.rua, /1º de Maio|1 de Maio/i);

    for (const data of ['31 de Janeiro', '10 de Junho', '15 de Agosto', '24 de Agosto', '28 de Maio', '4 de Outubro', '2 de Maio', '1º de Dezembro']) {
      const m = analisarMoradaPT(`Rua ${data}, Lisboa`);
      assert.equal(m.numero, '', data);
    }
  });

  it('tira andar, fração e nº do número de porta', () => {
    const a = analisarMoradaPT('Rua de Cedofeita 50 2º Esq, Porto');
    assert.equal(a.numero, '50');
    assert.equal(a.localidade, 'Porto');
    assert.match(a.rua, /Cedofeita/i);

    const b = analisarMoradaPT('Rua Augusta nº 200, Lisboa');
    assert.equal(b.numero, '200');

    const c = analisarMoradaPT('Rua Augusta n.º 200 r/c, Lisboa');
    assert.equal(c.numero, '200');

    const d = analisarMoradaPT('Av. da Boavista 1430 3º Dto, Porto');
    assert.equal(d.numero, '1430');
  });

  it('normaliza todos os formatos de CP7', () => {
    assert.equal(analisarMoradaPT('4000-442').codigoPostal, '4000-442');
    assert.equal(analisarMoradaPT('4000 442').codigoPostal, '4000-442');
    assert.equal(analisarMoradaPT('4000442').codigoPostal, '4000-442');
    assert.equal(analisarMoradaPT('Rua de Santa Catarina 112 4000-442, Porto').codigoPostal, '4000-442');
    assert.equal(analisarMoradaPT('4050-236').soCodigoPostal, true);
    const m = analisarMoradaPT('Rua de Egas Moniz 49 Porto 4050-236');
    assert.equal(m.codigoPostal, '4050-236');
    assert.equal(m.numero, '49');
    assert.match(m.rua, /Egas Moniz/i);
    assert.equal(m.localidade, 'Porto');
  });

  it('parte a localidade depois da vírgula e expande a rua', () => {
    const m = analisarMoradaPT('Av. da Boavista 1430, Porto');
    assert.equal(m.rua, 'Avenida da Boavista');
    assert.equal(m.ruaSemTipo, 'da Boavista');
    assert.equal(m.numero, '1430');
    assert.equal(m.localidade, 'Porto');
    assert.equal(m.comNumero, true);
    assert.equal(m.pareceMorada, true);
    assert.doesNotMatch(m.expandida, /1430-|\d{4}-\d{3}/);
  });
});

describe('GeoAPI.pt, circuito Photon e cache', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    _teste.limpar();
    _teste.definirEspacoNominatim(0);
  });
  afterEach(() => {
    _teste.limpar();
    globalThis.fetch = originalFetch;
  });

  it('lê centro, localidade e artéria da GeoAPI.pt', async () => {
    _teste.definirFetch(async (url) => {
      assert.match(String(url), /json\.geoapi\.pt\/cp\/4050-236/);
      return jsonRes(200, {
        CP: '4050-236',
        Distrito: 'Porto',
        Concelho: 'Porto',
        Localidade: 'Porto',
        partes: [{ Artéria: 'Rua Egas Moniz' }],
        centro: [41.16231739887031, -8.617431195895833],
      });
    });
    const r = await procurarCodigoPostalPT('4050-236');
    assert.ok(r);
    assert.equal(r!.category, 'morada');
    assert.equal(r!.title, 'Rua Egas Moniz');
    assert.equal(r!.latitude, 41.16231739887031);
    assert.equal(r!.longitude, -8.617431195895833);
    assert.match(r!.subtitle, /Porto/);
    assert.match(r!.subtitle, /4050-236/);
  });

  it('guarda 404 da GeoAPI e não guarda 5xx nem timeout', async () => {
    let chamadas = 0;
    _teste.definirFetch(async () => {
      chamadas++;
      return jsonRes(404, { msg: 'não encontrado' });
    });
    assert.equal(await procurarCodigoPostalPT('1000-001'), null);
    assert.equal(await procurarCodigoPostalPT('1000-001'), null);
    assert.equal(chamadas, 1);

    _teste.limpar();
    chamadas = 0;
    _teste.definirFetch(async () => {
      chamadas++;
      return jsonRes(503, { erro: true });
    });
    assert.equal(await procurarCodigoPostalPT('1000-002'), null);
    assert.equal(await procurarCodigoPostalPT('1000-002'), null);
    assert.equal(chamadas, 2);
    assert.equal(_teste.cacheCpTamanho(), 0);
  });

  it('abre o circuito do Photon em 429 e não envenena a cache', async () => {
    const urls: string[] = [];
    _teste.definirFetch(async (url) => {
      urls.push(String(url));
      if (String(url).includes('photon.komoot.io')) return jsonRes(429, { error: 'slow down' });
      if (String(url).includes('nominatim.openstreetmap.org')) return jsonRes(503, { error: 'down' });
      return jsonRes(500, {});
    });
    const analise = analisarMoradaPT('Rua de Santa Catarina 112, Porto');
    const primeira = await geocodificarMoradaPT(analise);
    assert.deepEqual(primeira, []);
    assert.ok(_teste.photonBloqueadoAte() > Date.now());
    assert.equal(_teste.cacheMoradasTamanho(), 0);

    const photonAntes = urls.filter((u) => u.includes('photon.komoot.io')).length;
    assert.equal(photonAntes, 1);
    await geocodificarMoradaPT(analise);
    const photonDepois = urls.filter((u) => u.includes('photon.komoot.io')).length;
    assert.equal(photonDepois, 1, 'com o circuito aberto o Photon não volta a ser pedido');
    assert.equal(_teste.cacheMoradasTamanho(), 0);
  });

  it('não faz dois pedidos concorrentes ao Photon', async () => {
    let photon = 0;
    _teste.definirFetch(async (url) => {
      if (String(url).includes('photon.komoot.io')) {
        photon++;
        return jsonRes(200, {
          features: [{
            geometry: { coordinates: [-8.6065, 41.1476] },
            properties: { countrycode: 'PT', type: 'street', name: 'Rua de Santa Catarina', street: 'Rua de Santa Catarina', city: 'Porto', osm_id: 1, osm_type: 'W' },
          }],
        });
      }
      return jsonRes(200, []);
    });
    await geocodificarMoradaPT(analisarMoradaPT('Rua de Santa Catarina 112, Porto'));
    assert.equal(photon, 1);
  });
});

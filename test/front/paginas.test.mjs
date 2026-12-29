import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { catalogoBase, lerSite } from './ajuda.mjs';

const PAGINAS = ['index.html', 'produto.html', 'como-fiz.html'];
const noSite = (caminho) => existsSync(new URL(`../../site/${caminho}`, import.meta.url));
const abrir = (arquivo) => new JSDOM(lerSite(arquivo)).window.document;
const interno = (ref) => ref && !/^(https?:|mailto:|#|data:)/.test(ref);
const semQueryEHash = (ref) => ref.split(/[?#]/)[0];

describe.each(PAGINAS)('%s', (arquivo) => {
  const doc = abrir(arquivo);

  it('tem idioma, título, descrição e um único h1', () => {
    expect(doc.documentElement.lang).toBe('pt-BR');
    expect(doc.title.length).toBeGreaterThan(3);
    expect(doc.querySelector('meta[name="description"]')?.content.length).toBeGreaterThan(20);
    expect(doc.querySelectorAll('h1').length).toBeLessThanOrEqual(1);
  });

  it('nenhum link, imagem, script ou estilo interno aponta para um arquivo que não existe', () => {
    const referencias = [
      ...[...doc.querySelectorAll('a[href]')].map((e) => e.getAttribute('href')),
      ...[...doc.querySelectorAll('img[src], script[src]')].map((e) => e.getAttribute('src')),
      ...[...doc.querySelectorAll('link[href]')].map((e) => e.getAttribute('href')),
    ].filter(interno);

    const quebradas = referencias.filter((ref) => !noSite(semQueryEHash(ref)));
    expect(quebradas).toEqual([]);
  });

  it('toda imagem escrita no HTML tem texto alternativo', () => {
    for (const img of doc.querySelectorAll('img')) expect(img.hasAttribute('alt')).toBe(true);
  });

  it('carrega o estilo dos componentes depois do tema', () => {
    const estilos = [...doc.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.getAttribute('href'));
    expect(estilos.at(-1)).toBe('css/componentes.css');
  });
});

describe('navegação', () => {
  it('a vitrine e a página de produto levam ao "Como fiz"', () => {
    for (const arquivo of ['index.html', 'produto.html']) {
      expect(abrir(arquivo).querySelector('.menu a').getAttribute('href')).toBe('como-fiz.html');
    }
  });

  it('o "Como fiz" volta para a loja', () => {
    expect(abrir('como-fiz.html').querySelector('.menu a').getAttribute('href')).toBe('index.html');
  });
});

describe('como-fiz.html', () => {
  const doc = abrir('como-fiz.html');
  const titulos = [...doc.querySelectorAll('h2')].map((h) => h.textContent);

  it('explica a arquitetura, o pedido, as decisões, os limites da conta e o uso de IA', () => {
    expect(titulos).toEqual(expect.arrayContaining(['Arquitetura', 'O caminho de um pedido', 'Uso de IA']));
    expect(titulos.some((t) => t.startsWith('Decisões'))).toBe(true);
    expect(titulos.some((t) => t.includes('conta do bootcamp'))).toBe(true);
  });

  it('menciona o uso de IA com clareza (o que a IA fez e o que eu fiz)', () => {
    const texto = doc.body.textContent;
    expect(texto).toContain('Claude');
    expect(texto).toContain('Anthropic');
    expect(texto).toMatch(/escolhi a arquitetura/);
  });

  it('mostra o diagrama, com descrição para quem usa leitor de tela', () => {
    const diagrama = doc.querySelector('.diagrama img');
    expect(diagrama.getAttribute('src')).toBe('images/arquitetura.svg');
    expect(diagrama.getAttribute('alt').length).toBeGreaterThan(80);
  });

  it('aponta para o repositório do GitHub', () => {
    const links = [...doc.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links).toContain('https://github.com/erickmorais1/you-aws');
  });
});

describe('fotos dos produtos', () => {
  const comum = lerSite('js/comum.js');
  const fotos = Object.fromEntries([...comum.matchAll(/(\w+):\s*"(images\/products\/[\w-]+\.webp)"/g)].map((m) => [m[1], m[2]]));

  it('todo produto do catálogo tem foto cadastrada, e o arquivo existe', () => {
    for (const produto of catalogoBase) {
      expect(fotos[produto.icone], `sem foto para "${produto.icone}"`).toBeTruthy();
      expect(noSite(fotos[produto.icone]), `arquivo ${fotos[produto.icone]} não existe`).toBe(true);
    }
  });
});

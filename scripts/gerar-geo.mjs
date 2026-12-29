// Gera o conteúdo estático para GEO a partir de site/data/products.json.
// Rode antes de cada deploy: node scripts/gerar-geo.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { USOS } from "../lambdas/ia/enriquecimento.mjs";

const BASE = "https://d1akn7elu457t3.cloudfront.net";
const SITE = new URL("../site/", import.meta.url);
const ler = (a) => readFileSync(fileURLToPath(new URL(a, SITE)), "utf8");
const gravar = (a, t) => writeFileSync(fileURLToPath(new URL(a, SITE)), t);

const produtos = JSON.parse(ler("data/products.json"));
const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const preco = (v) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pagina = (p) => `tenis-${p.id}.html`;
const foto = (p) => `images/products/${p.icone}.webp`;
const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`;
const destaques = (p) => `<ul class="card-destaques">${p.destaques.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>`;

// Só perguntas que o catálogo e as regras da loja respondem.
const perguntas = (p) => [
  ...(USOS[p.id] ? [[`Em quais situações o ${p.nome} é indicado?`, `${USOS[p.id].join(", ")}.`]] : []),
  [`Para que serve o ${p.nome}?`, `É o tênis da YOU para a categoria ${p.categoria}. ${p.descricao}`],
  [`Quais são os destaques do ${p.nome}?`, `${p.destaques.join(", ")}.`],
  [`Quanto custa o ${p.nome}?`, `${preco(p.preco)}.`],
  [`Para qual público é o ${p.nome}?`, `O modelo é classificado como ${p.genero.toLowerCase()}.`],
];

const modelo = ler("produto.html");

for (const p of produtos) {
  const url = `${BASE}/${pagina(p)}`;
  const titulo = `${p.nome}: tênis de ${p.categoria.toLowerCase()} — YOU`;
  const dados = {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": url,
    url,
    sku: p.id,
    name: p.nome,
    description: p.descricao,
    category: p.categoria,
    image: `${BASE}/${foto(p)}`,
    brand: { "@type": "Brand", name: "YOU" },
    audience: { "@type": "PeopleAudience", suggestedGender: p.genero === "Masculino" ? "male" : "unisex" },
    additionalProperty: [
      ...p.destaques.map((d) => ({ "@type": "PropertyValue", name: "Destaque", value: d })),
      ...(USOS[p.id] ?? []).map((u) => ({ "@type": "PropertyValue", name: "Indicado para", value: u })),
    ],
    offers: { "@type": "Offer", url, price: p.preco.toFixed(2), priceCurrency: "BRL" },
  };
  const conteudo = `
    <div class="produto-imagem">
      <img src="${foto(p)}" alt="Tênis ${esc(p.nome)} da categoria ${esc(p.categoria)}" width="900" height="600">
    </div>
    <div class="produto-info" style="--cor-produto:${p.corPrincipal}">
      <span class="card-categoria">${esc(p.categoria)} · ${esc(p.genero)}</span>
      <h1>${esc(p.nome)}</h1>
      <p class="produto-preco">${preco(p.preco)}</p>
      <p class="produto-descricao">${esc(p.descricao)}</p>
      ${destaques(p)}
    </div>`;
  const faq = `
  <section aria-label="Perguntas frequentes">
    <h2>Perguntas frequentes</h2>
    ${perguntas(p).map(([q, r]) => `<h3>${esc(q)}</h3>\n    <p>${esc(r)}</p>`).join("\n    ")}
  </section>`;

  const html = modelo
    .replace(/<title>.*?<\/title>/, `<title>${esc(titulo)}</title>`)
    .replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${esc(p.descricao)}">\n<link rel="canonical" href="${url}">\n${jsonLd(dados)}`)
    .replace("<body>", `<body data-id="${p.id}">`)
    .replace(/(<article id="produto"[^>]*>)[\s\S]*?<\/article>/, (_, abre) => `${abre}${conteudo}\n  </article>\n${faq}`);
  gravar(pagina(p), html);
}

// Vitrine: os cards vão no HTML; o app.js os substitui quando a API responde.
const cards = produtos.map((p) => `
      <article class="card" style="--cor-produto:${p.corPrincipal}">
        <a class="card-imagem" href="${pagina(p)}" tabindex="-1" aria-hidden="true"><img src="${foto(p)}" alt="Tênis ${esc(p.nome)} da categoria ${esc(p.categoria)}" loading="lazy"></a>
        <div class="card-corpo">
          <span class="card-categoria">${esc(p.categoria)} · ${esc(p.genero)}</span>
          <h2 class="card-nome"><a href="${pagina(p)}">${esc(p.nome)}</a></h2>
          <p class="card-descricao">${esc(p.descricao)}</p>
          ${destaques(p)}
          <p class="card-preco">${preco(p.preco)}</p>
        </div>
      </article>`).join("");
const lista = {
  "@context": "https://schema.org",
  "@type": "ItemList",
  itemListElement: produtos.map((p, i) => ({ "@type": "ListItem", position: i + 1, name: p.nome, url: `${BASE}/${pagina(p)}` })),
};

let index = ler("index.html");
if (!index.includes("<!-- geo:cards -->")) {
  index = index
    .replace(/(<div id="vitrine"[^>]*>)[\s\S]*?<\/div>/, "$1\n<!-- geo:cards --><!-- /geo:cards -->\n    </div>")
    .replace("</head>", "<!-- geo:dados --><!-- /geo:dados -->\n</head>");
}
index = index
  .replace(/<!-- geo:cards -->[\s\S]*?<!-- \/geo:cards -->/, () => `<!-- geo:cards -->${cards}\n<!-- /geo:cards -->`)
  .replace(/<!-- geo:dados -->[\s\S]*?<!-- \/geo:dados -->/, () => `<!-- geo:dados -->\n<link rel="canonical" href="${BASE}/">\n${jsonLd(lista)}\n<!-- /geo:dados -->`);
gravar("index.html", index);

const robos = ["OAI-SearchBot", "ChatGPT-User", "GPTBot", "Claude-SearchBot", "Claude-User", "ClaudeBot", "PerplexityBot", "Google-Extended"];
gravar("robots.txt", `${robos.map((r) => `User-agent: ${r}`).join("\n")}\nUser-agent: *\nAllow: /\n\nSitemap: ${BASE}/sitemap.xml\n`);

const urls = [`${BASE}/`, ...produtos.map((p) => `${BASE}/${pagina(p)}`)];
gravar("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${u}</loc></url>`).join("\n")}\n</urlset>\n`);

gravar("llms.txt", `# YOU\n\n> Loja de tênis com um modelo por propósito. Projeto de estudo, sem pagamento nem frete.\n\n## Produtos\n\n${produtos.map((p) => `- [${p.nome}](${BASE}/${pagina(p)}): ${p.categoria}, ${preco(p.preco)}. ${p.descricao}${USOS[p.id] ? ` Indicado para: ${USOS[p.id].join(", ")}.` : ""}`).join("\n")}\n`);

console.log(`GEO: ${produtos.length} páginas de produto, index, robots.txt, sitemap.xml e llms.txt.`);

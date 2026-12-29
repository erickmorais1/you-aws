// Situações de uso de cada tênis, escritas a partir da descrição do catálogo.
// Entram no texto que vira vetor (busca e assistente) e nas páginas de GEO (scripts/gerar-geo.mjs).
// O catálogo descreve características ("cano alto impermeável"); aqui entra o que a pessoa procura
// ("andar na lama"). Revise: o assistente repete estas frases como verdade sobre o produto.
export const USOS = {
  'corrida-01': ['corrida de rua', 'treinos longos no asfalto', 'corrida diária', 'caminhada rápida'],
  'social-01': ['trabalho no escritório', 'reuniões', 'jantar', 'eventos formais', 'uso diário com roupa social'],
  'trilha-01': ['trilha longa', 'caminhada em terreno irregular', 'dias de chuva', 'poças e terreno molhado', 'lama e barro', 'trekking'],
  'skate-01': ['andar de skate', 'skatepark', 'manobras de flip', 'uso na rua com desgaste forte'],
  'volei-01': ['vôlei em quadra', 'treinos com saltos repetidos', 'mudanças rápidas de direção', 'saque e ataque'],
  'basquete-01': ['basquete em quadra', 'saltos e arremessos', 'pouso de salto', 'proteção do tornozelo'],
};

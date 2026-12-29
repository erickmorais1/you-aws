// Base de conhecimento da loja além dos produtos (que vêm do DynamoDB).
// Só entra aqui o que o sistema realmente faz: o assistente não pode prometer o que a loja não tem.
export const INFORMACOES = [
  {
    id: 'info-pedidos',
    titulo: 'Como comprar e acompanhar um pedido',
    texto:
      'Para comprar, adicione os tênis ao carrinho, abra o carrinho, informe nome e e-mail e finalize o pedido. ' +
      'O pedido é recebido na hora com o status PENDENTE; em poucos segundos a loja confere o estoque e o pedido fica CONFIRMADO ou REJEITADO. ' +
      'Um pedido é rejeitado quando não há estoque suficiente de algum tênis. Se for rejeitado, o carrinho é mantido para a pessoa ajustar e tentar de novo.',
  },
  {
    id: 'info-limites',
    titulo: 'Limites por pedido',
    texto:
      'Cada pedido aceita de 1 a 10 itens e no máximo 10 unidades de cada tênis. ' +
      'O preço é sempre o do catálogo da loja, calculado no servidor no momento do pedido.',
  },
  {
    id: 'info-loja',
    titulo: 'Sobre a YOU',
    texto:
      'A YOU é uma loja de tênis com um modelo para cada propósito: corrida, social, trilha, skate, vôlei e basquete, um modelo de cada. ' +
      'É um projeto de estudo do Bootcamp AI/R. Esta loja não tem cadastro de clientes nem pagamento online e não calcula frete. ' +
      'Esta base de conhecimento não traz informações sobre trocas, devoluções, garantia, prazos de entrega ou tabela de tamanhos.',
  },
];

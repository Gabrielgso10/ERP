/** Teclas do PDV. A mesma lista vale para o funcionamento, as dicas nos botões e a tela Aparelhos. */
export const POS_KEYS = {
  search: "F2",
  quantity: "F3",
  discount: "F4",
  dinheiro: "F6",
  pix: "F7",
  cartao_debito: "F8",
  cartao_credito: "F9",
  finish: "F10",
} as const;

export const POS_KEY_HELP: [string, string][] = [
  [POS_KEYS.search, "Ir para a busca (ou começar a próxima venda)"],
  ["↓ ↑ → ←", "Andar pelos produtos encontrados; Enter coloca na venda"],
  [POS_KEYS.quantity, "Mudar a quantidade do último item"],
  [POS_KEYS.discount, "Desconto"],
  [POS_KEYS.dinheiro, "Receber em dinheiro: digite quanto o cliente deu e veja o troco"],
  [POS_KEYS.pix, "Pix"],
  [POS_KEYS.cartao_debito, "Cartão de débito"],
  [POS_KEYS.cartao_credito, "Cartão de crédito"],
  [POS_KEYS.finish, "Finalizar a venda (na tela seguinte, imprime o cupom)"],
];

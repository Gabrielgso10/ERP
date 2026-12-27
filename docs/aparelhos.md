# Impressora, leitor e teclado

Tudo é configurado e testado na tela **Aparelhos** (botão no PDV, em Configurações e em Minha conta). As escolhas ficam no
navegador de cada computador ou celular, porque a impressora do balcão não é a mesma do escritório.

## O que é reconhecido sozinho e o que não é

| Aparelho | Como funciona | O que a pessoa precisa fazer |
| --- | --- | --- |
| Teclado, mouse, toque | O sistema operacional entrega pronto ao navegador | Nada |
| Leitor de código de barras | Digita como um teclado muito rápido; o ERP reconhece pelo ritmo | Ligar no USB ou parear. Ele precisa estar em modo teclado (USB HID) |
| Impressora instalada | Pela impressão normal do navegador | Instalar no sistema e escolher na janela de impressão |
| Térmica direta (ESC/POS) | WebUSB ou Web Serial, sem janela; corta e abre a gaveta | Autorizar uma vez em Aparelhos |

O navegador não deixa um site listar os aparelhos ligados nem usar uma impressora sem autorização. Por isso a primeira
conexão é sempre um clique da pessoa.

## Onde a impressão direta funciona

| Navegador | USB | Bluetooth ou serial |
| --- | --- | --- |
| Chrome e Edge no Windows | Só sem o driver da impressora (ele bloqueia o acesso): prefira a impressora instalada | Sim, com a impressora pareada |
| Chrome e Edge no Mac e no Linux | Sim | Sim |
| Chrome no Android | Sim, com cabo OTG | Bluetooth desde a versão 137 |
| Firefox no computador | Não | Web Serial desde a versão 151 |
| Safari, iPhone e iPad | Não | Não |

Só funciona com HTTPS (ou em `localhost`). Impressora de rede não recebe impressão direta do navegador: use como impressora
instalada. Para não aparecer a janela de impressão no Windows, abra o navegador com `--kiosk-printing`.

Fontes: [WebUSB](https://caniuse.com/webusb), [driver no Windows](https://cellivar.github.io/WebZLP/docs/windows_driver),
[serial por Bluetooth](https://developer.chrome.com/blog/serial-over-bluetooth),
[serial por Bluetooth no Android](https://groups.google.com/a/chromium.org/g/blink-dev/c/BqUGCcurReE),
[Web Serial no Firefox](https://hacks.mozilla.org/2026/05/web-serial-support-in-firefox/).

## Para quem programa

- `useScanner` (`src/components/use-scanner.ts`) recebe a leitura em qualquer ponto da tela, desfaz o que foi digitado no campo
  em foco e segura o Enter. Uma tela nova que aceite código de barras deve usá-lo, com `findByCode` para achar o item.
- `useReceiptPrinter` (`src/components/receipt-printer.tsx`) imprime pelo modo escolhido. O conteúdo do cupom vem sempre de
  `getReceipt` (`src/server/receipt.ts`), que confere o acesso à venda.
- O cabeçalho `Permissions-Policy` não pode bloquear `usb` nem `serial`.

## Conferir com aparelho de verdade

Os testes automáticos usam leitor e impressora simulados. Antes de liberar emissão fiscal em produção, homologue cada modelo
de impressora e largura de papel: leiaute do DANFE NFC-e completo e legível, QR Code lido por um celular, acentos, logo, corte
e gaveta.

Quando a impressora para de responder, o ERP não sabe o que já foi impresso: ele derruba a conexão, pede para olhar o cupom e a
gaveta e recusa novos envios enquanto o anterior não terminar. A venda já está registrada em qualquer caso.

O leitor é reconhecido pelo ritmo das teclas, o que não é uma garantia. Dentro de campos a regra é mais dura, e o
reconhecimento pode ser desligado por aparelho.

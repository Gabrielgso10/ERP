// Emite uma NFC-e (padaria) e uma NFS-e nacional (salão) em HOMOLOGAÇÃO.
//
// Sem credenciais (provedor simulado):
//   node --experimental-strip-types demo-homologacao.ts
// Com a Focus NFe (homologação, sem valor fiscal):
//   FOCUS_TOKEN_HOMOLOGACAO=... CNPJ_EMITENTE=... MUNICIPIO_IBGE=... \
//   node --experimental-strip-types demo-homologacao.ts --focus
import { randomUUID } from "node:crypto";
import {
  FocusNFe, FormaPagamento, type ProvedorFiscal, ProvedorSimulado, type Servico, type Venda,
} from "./src/index.ts";

const env = process.env;
let provedor: ProvedorFiscal;
if (process.argv.includes("--focus")) {
  if (!env.FOCUS_TOKEN_HOMOLOGACAO) { console.error("Defina FOCUS_TOKEN_HOMOLOGACAO."); process.exit(2); }
  provedor = new FocusNFe({ token: env.FOCUS_TOKEN_HOMOLOGACAO, ambiente: "homologacao" }); // nunca produção aqui
} else {
  provedor = new ProvedorSimulado();
}

const emitente = {
  cnpj: env.CNPJ_EMITENTE ?? "00000000000191",
  codigoMunicipioIbge: env.MUNICIPIO_IBGE ?? "3550308",
  inscricaoMunicipal: env.INSCRICAO_MUNICIPAL || undefined,
};
const sufixo = randomUUID().slice(0, 8);

const venda: Venda = {
  referencia: `venda-${sufixo}`,
  emitente,
  itens: [
    { codigo: "PAO-FR", descricao: "PAO FRANCES", ncm: "19059090", quantidade: 0.5, unidade: "KG", valorUnitarioCentavos: 1890 },
    { codigo: "CAFE-P", descricao: "CAFE COADO PEQUENO", ncm: "21011110", quantidade: 1, unidade: "UN", valorUnitarioCentavos: 500 },
  ],
  pagamentos: [{ forma: FormaPagamento.pix, valorCentavos: 1445 }],
};
const r = await provedor.emitirNfce(venda);
console.log(`NFC-e ${r.referencia}: ${r.status} n.${r.numero ?? "-"} ${r.mensagem ?? ""}`);
if (r.urlDanfe) console.log("  DANFE:", r.urlDanfe);

const servico: Servico = {
  referencia: `atend-${sufixo}`,
  emitente,
  tomador: { nome: "Cliente Teste", cpf: "12345678909" },
  descricao: "Corte de cabelo masculino",
  valorCentavos: 4500,
  codigoTributacaoNacional: env.CTRIBNAC ?? "060101", // confirmar com contador
};
let s = await provedor.emitirNfse(servico);
for (let i = 0; i < 10 && s.status === "processando"; i++) { // NFS-e nacional é assíncrona
  await new Promise((ok) => setTimeout(ok, 3000));
  s = await provedor.consultarNfse(servico.referencia);
}
console.log(`NFS-e ${s.referencia}: ${s.status} n.${s.numero ?? "-"} ${s.mensagem ?? ""}`);
if (s.urlDanfe) console.log("  DANFSe:", s.urlDanfe);

import "server-only";
import { DOMParser } from "@xmldom/xmldom";
import { avaliarConsulta, pedidoConsulta, type DocumentoConsulta } from "@/lib/fiscal/consulta";

const SOAP = "http://www.w3.org/2003/05/soap-envelope";
const NFE = "http://www.portalfiscal.inf.br/nfe";
const WSDL = NFE + "/wsdl/NFeConsultaProtocolo4";
const MAX_BYTES = 64 * 1024;

type Transporte = (pedido: {
  corpo: string;
  contentType: string;
  signal: AbortSignal;
}) => Promise<{ status: number; corpo: string }>;

type Motivo = "inativa" | "fora_do_escopo" | "tempo_esgotado" | "falha_transporte" | "xml_invalido" | "inconclusiva" | "evidencia";
type Evidencia = ReturnType<typeof avaliarConsulta>;
type Resultado = {
  evidencia: Evidencia;
  auditoria: { motivo: Motivo; oficial: false; instante: string };
};

// Um filho direto por campo. Não buscar descendentes pelo nome: um segundo
// protocolo, Fault ou grupo aninhado não pode substituir o valor esperado.
function filhos(no: Element, ns: string, nomes: string[]) {
  const mapa = new Map<string, Element>();
  let ordem = -1;
  for (let i = 0; i < no.childNodes.length; i++) {
    const filho = no.childNodes[i];
    if (filho.nodeType === 3 && !filho.nodeValue?.trim()) continue;
    const el = filho as Element;
    const posicao = nomes.indexOf(el.localName);
    if (filho.nodeType !== 1 || el.namespaceURI !== ns || posicao <= ordem) {
      throw new Error("Estrutura inesperada");
    }
    ordem = posicao;
    for (let j = 0; j < el.attributes.length; j++) {
      const attr = el.attributes[j];
      if (attr.namespaceURI === "http://www.w3.org/2000/xmlns/") continue;
      if (attr.name === "versao" && ["retConsSitNFe", "protNFe"].includes(el.localName)) continue;
      if (attr.name === "Id" && el.localName === "infProt") continue;
      throw new Error("Atributo inesperado");
    }
    mapa.set(el.localName, el);
  }
  return mapa;
}

function unico(no: Element, ns: string, nome: string) {
  const el = filhos(no, ns, [nome]).get(nome);
  if (!el) throw new Error("Grupo ausente");
  return el;
}

function texto(campos: Map<string, Element>, nome: string) {
  const el = campos.get(nome);
  if (!el || el.childNodes.length !== 1 || el.firstChild?.nodeType !== 3 || !el.textContent?.trim()) {
    throw new Error("Campo inválido");
  }
  if (nome === "dhRecbto" && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(el.textContent) ||
      !Number.isFinite(Date.parse(el.textContent)))) throw new Error("Data inválida");
  return el.textContent;
}

function lerResposta(xml: string) {
  // Subconjunto restrito de homologação. Não aceitar DTD, entidades externas,
  // CDATA, instruções extras ou mensagens extensas antes de construir o DOM.
  if (typeof xml !== "string" || Buffer.byteLength(xml) > MAX_BYTES ||
      xml.includes("<!") || xml.includes("\0") || xml.split("<").length > 160) throw new Error("XML recusado");
  const corpo = xml.replace(/^\uFEFF?\s*<\?xml version="1\.0"(?: encoding="UTF-8")?\?>/i, "");
  if (corpo.includes("<?")) throw new Error("Instrução inesperada");
  const invalidar = () => { throw new Error("XML inválido"); };
  const dom = new DOMParser({ errorHandler: { warning: invalidar, error: invalidar, fatalError: invalidar } })
    .parseFromString(corpo.trim(), "text/xml") as unknown as Document;
  const raiz = dom.documentElement;
  if (dom.childNodes.length !== 1 || raiz.namespaceURI !== SOAP || raiz.localName !== "Envelope") invalidar();
  const mensagem = unico(unico(raiz, SOAP, "Body"), WSDL, "nfeResultMsg");
  const ret = unico(mensagem, NFE, "retConsSitNFe");
  if (ret.getAttribute("versao") !== "4.00") invalidar();
  // Eventos e cancelamentos têm contratos próprios. Sem validar a assinatura
  // do evento, não se pode ignorá-lo e concluir que a nota segue autorizada.
  const comuns = ["tpAmb", "verAplic", "cStat", "xMotivo", "dhRecbto", "chNFe"];
  const campos = filhos(ret, NFE, ["tpAmb", "verAplic", "cStat", "xMotivo", "cUF", "dhRecbto", "chNFe", "protNFe"]);
  const dados = (grupo: Map<string, Element>) => Object.fromEntries(comuns.map((n) => [n, texto(grupo, n)]));
  const situacao = { ...dados(campos), cUF: texto(campos, "cUF") };
  const prot = campos.get("protNFe");
  if (!prot) return situacao;
  if (prot.getAttribute("versao") !== "4.00") invalidar();
  const inf = filhos(unico(prot, NFE, "infProt"), NFE, [
    "tpAmb", "verAplic", "chNFe", "dhRecbto", "nProt", "digVal", "cStat", "xMotivo",
  ]);
  if (inf.has("digVal")) texto(inf, "digVal");
  return { ...situacao, protNFe: { infProt: { ...dados(inf), nProt: texto(inf, "nProt") } } };
}

/** Contrato de laboratório para SP. Sem URL, credenciais, persistência ou ativação no ERP. */
export async function consultarLocal(documento: DocumentoConsulta, transporte?: Transporte): Promise<Resultado> {
  const concluir = (motivo: Motivo, evidencia: Evidencia = { tipo: "inconclusiva" }): Resultado => ({
    evidencia, auditoria: { motivo, oficial: false, instante: new Date().toISOString() },
  });
  if (!transporte) return concluir("inativa");
  const doc = { ...documento };
  const pedido = pedidoConsulta(doc);
  if (!pedido || pedido.tpAmb !== "2" || !pedido.chNFe.startsWith("35")) return concluir("fora_do_escopo");
  // Só valores validados (ambiente numérico e chave alfanumérica, serviço e versão constantes).
  const corpo = `<s:Envelope xmlns:s="${SOAP}"><s:Body><nfeDadosMsg xmlns="${WSDL}">` +
    `<consSitNFe xmlns="${NFE}" versao="${pedido.versao}"><tpAmb>${pedido.tpAmb}</tpAmb>` +
    `<xServ>${pedido.xServ}</xServ><chNFe>${pedido.chNFe}</chNFe></consSitNFe></nfeDadosMsg></s:Body></s:Envelope>`;
  const contentType = `application/soap+xml; charset=utf-8; action="${WSDL}/nfeConsultaNF"`;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const limite = new Promise<null>((resolve) => {
      timer = setTimeout(() => { resolve(null); controller.abort(); }, 5000);
    });
    const resposta = await Promise.race([limite, transporte({ corpo, contentType, signal: controller.signal })]);
    if (!resposta) return concluir("tempo_esgotado");
    if (resposta.status !== 200) return concluir("falha_transporte");
    try {
      const evidencia = avaliarConsulta(doc, lerResposta(resposta.corpo));
      return concluir(evidencia.tipo === "inconclusiva" ? "inconclusiva" : "evidencia", evidencia);
    } catch {
      return concluir("xml_invalido");
    }
  } catch {
    return concluir("falha_transporte");
  } finally {
    clearTimeout(timer);
  }
}

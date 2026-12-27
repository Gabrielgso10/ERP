"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { Bluetooth, Keyboard, Printer, ScanBarcode, Usb } from "lucide-react";
import { updateDeviceSettings, useDeviceSettings } from "@/components/device-settings";
import { connectPrinter, directSupport, PrinterError, printerPresence, watchPrinters, type PrinterPresence } from "@/components/printer";
import { useReceiptPrinter } from "@/components/receipt-printer";
import { Button, Card, FormMessage, Select, cx } from "@/components/ui";
import { useScanner } from "@/components/use-scanner";
import { formatDateTime } from "@/lib/format";
import { POS_KEY_HELP } from "@/lib/pos-shortcuts";
import { sampleReceipt } from "@/lib/receipt-data";

const noSubscribe = () => () => {};
/** O servidor não sabe que aparelho é: só depois de montar no navegador. */
const useMounted = () => useSyncExternalStore(noSubscribe, () => true, () => false);

const MODES = [
  ["sistema", "Impressora instalada no computador", "Qualquer impressora que já imprime de outros programas, inclusive as de rede e Wi-Fi."],
  ["direta", "Térmica direta, sem janela de impressão", "Imprime, corta o papel e abre a gaveta. USB ou Bluetooth, no Chrome ou Edge."],
] as const;

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Card className="space-y-4">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        {icon}
        {title}
      </h2>
      {children}
    </Card>
  );
}

function Status({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-2 text-sm">
      <span aria-hidden className={cx("size-2.5 shrink-0 rounded-full", ok ? "bg-success-600" : "bg-slate-300")} />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

function Check({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-0.5 size-4" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
    </label>
  );
}

function PrinterSection({ companyName, logoVersion, sells }: { companyName: string; logoVersion: string | null; sells: boolean }) {
  const settings = useDeviceSettings();
  const mounted = useMounted();
  const printer = useReceiptPrinter();
  const [present, setPresent] = useState<PrinterPresence>("missing");
  const [error, setError] = useState<string | null>(null);
  const { mode, link } = settings;
  const printing = printer.state.status === "printing";

  // A impressora já autorizada é reconhecida sozinha ao abrir a tela e ao ligar o cabo.
  useEffect(() => {
    let active = true;
    const check = () =>
      void printerPresence().then(
        (p) => active && setPresent(p),
        () => active && setPresent("missing"),
      );
    check();
    const stop = watchPrinters(check);
    return () => {
      active = false;
      stop();
    };
  }, [link]);

  const support = mounted ? directSupport() : { usb: false, serial: false, secure: true };
  const windows = mounted && /Windows/.test(navigator.userAgent);

  async function connect(via: "usb" | "serial") {
    setError(null);
    printer.reset();
    try {
      await connectPrinter(via);
    } catch (e) {
      setError(e instanceof PrinterError ? e.message : "Não foi possível conectar.");
    }
  }

  return (
    <Section icon={<Printer className="size-5 text-emerald-700" aria-hidden />} title="Impressora do cupom">
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="sr-only">Como imprimir</legend>
        {MODES.map(([value, title, hint]) => (
          <label
            key={value}
            className={cx(
              "flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm",
              mode === value ? "border-emerald-500 ring-1 ring-emerald-500" : "border-slate-200 hover:border-slate-400",
            )}
          >
            <input type="radio" name="mode" value={value} className="mt-0.5" checked={mode === value} onChange={() => updateDeviceSettings({ mode: value })} />
            <span>
              <span className="font-medium">{title}</span>
              <span className="block text-xs text-slate-500">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {mode === "direta" && mounted && (
        <div className="space-y-3 rounded-md bg-slate-50 p-3">
          <Status ok={!!link && present === "found"}>
            {!link
              ? "Nenhuma impressora conectada."
              : present === "ambiguous"
                ? `${link.name}: há mais de uma igual autorizada. Conecte de novo e escolha a do cupom.`
              : present === "missing"
                ? `${link.name}: não encontrada. Ligue a impressora ou conecte de novo.`
                : link.via === "usb"
                  ? `${link.name}: reconhecida.`
                  : `${link.name}: autorizada. Imprima um teste para saber se está ligada.`}
          </Status>
          {!support.secure ? (
            <p className="text-sm text-amber-900">A impressão direta só funciona quando o endereço do ERP começa por https.</p>
          ) : !support.usb && !support.serial ? (
            <p className="text-sm text-amber-900">
              Este navegador não fala direto com impressoras. Use o Chrome ou o Edge no computador ou no Android, ou escolha a impressora instalada. No
              iPhone e no iPad não há essa opção.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {support.usb && (
                <Button type="button" variant="secondary" onClick={() => void connect("usb")}>
                  <Usb className="mr-2 size-4 shrink-0" aria-hidden /> Conectar por USB
                </Button>
              )}
              {support.serial && (
                <Button type="button" variant="secondary" onClick={() => void connect("serial")}>
                  <Bluetooth className="mr-2 size-4 shrink-0" aria-hidden /> Conectar por Bluetooth ou porta serial
                </Button>
              )}
            </div>
          )}
          <p className="text-xs text-slate-500">
            O navegador pede a sua autorização na primeira vez. No Bluetooth, pareie antes nas configurações do aparelho.
            {windows &&
              " No Windows, a impressora USB que já tem driver instalado costuma recusar a conexão direta: nesse caso use “Impressora instalada no computador”."}
          </p>
          <FormMessage message={error ?? undefined} />
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-slate-700">Largura do papel</span>
          <Select name="paper" value={settings.paper} onChange={(e) => updateDeviceSettings({ paper: e.target.value === "58" ? 58 : 80 })}>
            <option value={80}>80 mm (mais comum)</option>
            <option value={58}>58 mm (estreito)</option>
          </Select>
        </label>
        {mode === "direta" && link?.via === "serial" && (
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-slate-700">Velocidade da porta</span>
            <Select name="baud" value={settings.baud} onChange={(e) => updateDeviceSettings({ baud: Number(e.target.value) })}>
              {[...new Set([9600, 19200, 38400, 57600, 115200, settings.baud])].map((b) => (
                <option key={b}>{b}</option>
              ))}
            </Select>
            <span className="text-xs text-slate-500">No Bluetooth não faz diferença. No cabo, veja no autoteste da impressora.</span>
          </label>
        )}
      </div>

      <div className="space-y-3">
        <Check label="Imprimir o cupom sozinho ao concluir a venda" checked={settings.auto} onChange={(auto) => updateDeviceSettings({ auto })} />
        {mode === "direta" && (
          <>
            <Check
              label="Abrir a gaveta nas vendas em dinheiro"
              hint="A gaveta precisa estar ligada na impressora."
              checked={settings.drawer}
              onChange={(drawer) => updateDeviceSettings({ drawer })}
            />
            <Check
              label="Imprimir com acentos"
              hint="Desmarque se saírem símbolos estranhos no lugar de ã, ç e é."
              checked={settings.accents}
              onChange={(accents) => updateDeviceSettings({ accents })}
            />
          </>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          onClick={() => void printer.print(async () => sampleReceipt(companyName, logoVersion, formatDateTime(new Date())))}
          disabled={printing || (mode === "direta" && !link)}
        >
          {printing ? "Imprimindo..." : "Imprimir teste"}
        </Button>
        {sells && mode === "direta" && link && (
          <Button type="button" variant="secondary" onClick={() => void printer.kickDrawer()} disabled={printing}>
            Testar gaveta
          </Button>
        )}
      </div>
      {printer.state.status === "error" && <FormMessage message={printer.state.message} />}
      {printer.state.status === "sent" && mode === "direta" && <FormMessage ok message="Enviado. Confira se saiu na impressora." />}

      {mode === "sistema" && (
        <details className="text-sm text-slate-600">
          <summary className="font-medium text-slate-700">Imprimir sem aparecer a janela de impressão (Windows)</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>Deixe a impressora do cupom como padrão no Windows.</li>
            <li>Copie o atalho do Chrome ou do Edge, clique na cópia com o botão direito e abra Propriedades.</li>
            <li>
              No fim do campo Destino, dê um espaço e escreva <code className="rounded bg-slate-100 px-1">--kiosk-printing</code>.
            </li>
            <li>Feche todas as janelas do navegador e abra o ERP por esse atalho.</li>
          </ol>
          <p className="mt-2">Tudo o que for impresso por esse atalho sai direto, sem perguntar.</p>
        </details>
      )}
      {printer.sheet}
    </Section>
  );
}

function ScannerSection() {
  const [code, setCode] = useState<string | null>(null);
  const { scanner } = useDeviceSettings();
  useScanner((c) => setCode(c));
  return (
    <Section icon={<ScanBarcode className="size-5 text-emerald-700" aria-hidden />} title="Leitor de código de barras">
      <Status ok={!!code}>
        {code ? (
          <>
            Leitor reconhecido. Último código: <strong className="tabular-nums">{code}</strong>
          </>
        ) : (
          scanner ? "Leia qualquer código de barras agora para testar." : "Reconhecimento desligado neste aparelho."
        )}
      </Status>
      <Check
        label="Reconhecer o leitor em qualquer ponto da tela"
        hint="Desligue se este aparelho não tem leitor ou se algo digitado muito rápido for tomado como código. Desligado, o leitor ainda escreve no campo onde está o cursor."
        checked={scanner}
        onChange={(on) => {
          setCode(null);
          updateDeviceSettings({ scanner: on });
        }}
      />
      <p className="text-sm text-slate-600">
        Não precisa conectar nada aqui: ligue o leitor no USB ou pareie o Bluetooth e use. Ele funciona no PDV, em produtos, no estoque, no inventário e
        nas compras, sem clicar em campo nenhum antes.
      </p>
      <details className="text-sm text-slate-600">
        <summary className="font-medium text-slate-700">Leu e não apareceu nada?</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>O leitor precisa estar no modo teclado (no manual: “USB HID” ou “Keyboard”), que é o padrão da maioria.</li>
          <li>Ligue a opção de enviar Enter no fim da leitura (no manual: “sufixo CR” ou “Add Enter”).</li>
          <li>No celular, toque uma vez na tela antes de ler.</li>
        </ul>
      </details>
    </Section>
  );
}

function InputSection({ sells }: { sells: boolean }) {
  const mounted = useMounted();
  const [key, setKey] = useState<string | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Unidentified") setKey(e.key === " " ? "Espaço" : e.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const mouse = mounted && window.matchMedia("(any-pointer: fine)").matches;
  const touch = mounted && window.matchMedia("(any-pointer: coarse)").matches;
  return (
    <Section icon={<Keyboard className="size-5 text-emerald-700" aria-hidden />} title="Teclado, mouse e toque">
      <div className="space-y-2">
        <Status ok={!!key}>
          {key ? (
            <>
              Teclado funcionando. Última tecla: <strong>{key}</strong>
            </>
          ) : (
            "Aperte uma tecla para testar o teclado."
          )}
        </Status>
        <Status ok={mouse}>{mouse ? "Mouse ou touchpad reconhecido." : "Nenhum mouse reconhecido."}</Status>
        <Status ok={touch}>{touch ? "Tela de toque reconhecida." : "Sem tela de toque."}</Status>
      </div>
      {sells && (
        <div>
          <h3 className="mb-2 text-sm font-semibold">Teclas do PDV</h3>
          <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1.5 text-sm">
            {POS_KEY_HELP.map(([k, text]) => (
              <div key={k} className="contents">
                <dt>
                  <kbd className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-sans text-xs font-medium whitespace-nowrap">{k}</kbd>
                </dt>
                <dd className="text-slate-600">{text}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-xs text-slate-500">Em alguns notebooks é preciso segurar Fn junto com a tecla.</p>
        </div>
      )}
    </Section>
  );
}

export function Devices({ companyName, logoVersion, printer, sells }: { companyName: string; logoVersion: string | null; printer: boolean; sells: boolean }) {
  return (
    <div className="grid items-start gap-6 xl:grid-cols-2">
      {printer && <PrinterSection companyName={companyName} logoVersion={logoVersion} sells={sells} />}
      <div className="grid gap-6">
        <ScannerSection />
        <InputSection sells={sells} />
      </div>
    </div>
  );
}

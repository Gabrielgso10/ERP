"use client";

import { useEffect, useEffectEvent } from "react";
import { getDeviceSettings } from "./device-settings";
import { SCAN_MAX_GAP_MS, ScanBuffer } from "@/lib/scanner";

type TextField = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function isField(el: Element | null): el is TextField {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
}

/** Muda o valor de um campo de modo que o React perceba. */
export function setFieldValue(el: TextField, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set?.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

/**
 * Recebe os códigos do leitor em qualquer ponto da tela, sem precisar clicar num campo antes.
 * O que o leitor "digitou" no campo que estava em foco é desfeito e o Enter dele não aperta botão nem
 * envia formulário. `before` é o texto que já estava no campo (ex.: "3*" na busca do PDV).
 * Com uma janela de confirmação aberta a leitura é descartada.
 */
export function useScanner(onScan: (code: string, ctx: { field: TextField | null; before: string }) => void) {
  const deliver = useEffectEvent(onScan);

  useEffect(() => {
    const buffer = new ScanBuffer();
    let field: TextField | null = null;
    let before = "";
    let timer: ReturnType<typeof setTimeout> | undefined;

    const finish = (code: string) => {
      if (field?.isConnected && field.value !== before) setFieldValue(field, before);
      if (!document.querySelector("dialog[open]")) deliver(code, { field, before });
      field = null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      clearTimeout(timer);
      if (e.isComposing || !getDeviceSettings().scanner) return buffer.reset();
      const { started, scan } = buffer.push({
        key: e.key,
        time: e.timeStamp,
        repeat: e.repeat,
        modified: e.ctrlKey || e.altKey || e.metaKey,
        inField: isField(document.activeElement),
      });
      if (started) {
        // O evento chega antes de o caractere entrar no campo.
        field = isField(document.activeElement) ? document.activeElement : null;
        before = field?.value ?? "";
      }
      if (scan) {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish(scan);
        return;
      }
      timer = setTimeout(() => {
        const code = buffer.flush();
        if (code) finish(code);
      }, SCAN_MAX_GAP_MS);
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);
}

let audio: AudioContext | undefined;

/** Bipe grave: código não cadastrado. O leitor já apita quando lê, então só o erro precisa de som. */
export function errorBeep() {
  try {
    audio ??= new AudioContext();
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = "square";
    osc.frequency.value = 220;
    gain.gain.value = 0.08;
    osc.connect(gain).connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + 0.25);
  } catch {
    // Sem som neste aparelho: a mensagem na tela basta.
  }
}

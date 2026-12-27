"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CircleHelp, TriangleAlert } from "lucide-react";
import { Button, cx } from "./ui";

type Options = { message: string; confirmLabel?: string; danger?: boolean };
type Request = Options & { resolve: (ok: boolean) => void };

let open: ((r: Request) => void) | null = null;

/** Pergunta com a cara do sistema (no lugar do window.confirm). Resolve `true` se a pessoa confirmar. */
export function askConfirm(options: Options): Promise<boolean> {
  if (!open) return Promise.resolve(window.confirm(options.message));
  return new Promise((resolve) => open!({ ...options, resolve }));
}

const confirmed = new WeakSet<HTMLFormElement>();

/** `onSubmit` de formulário que só envia depois da confirmação. */
export function confirmSubmit(options: Options) {
  return (e: FormEvent<HTMLFormElement>) => {
    const form = e.currentTarget;
    if (confirmed.delete(form)) return;
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    void askConfirm(options).then((ok) => {
      if (!ok || !form.isConnected) return;
      confirmed.add(form);
      form.requestSubmit(submitter?.isConnected ? submitter : null);
      // Se a validação do navegador barrou o envio, a próxima tentativa pergunta de novo.
      confirmed.delete(form);
    });
  };
}

/** Fica uma vez no layout do app. */
export function ConfirmHost() {
  const ref = useRef<HTMLDialogElement>(null);
  const [request, setRequest] = useState<Request | null>(null);

  useEffect(() => {
    open = (r) => {
      setRequest((current) => {
        current?.resolve(false);
        return r;
      });
      // O conteúdo precisa estar na tela antes de abrir, para o foco cair no botão certo.
      requestAnimationFrame(() => {
        const dialog = ref.current;
        if (!dialog) return;
        if (!dialog.open) dialog.showModal();
        // Ação que não volta atrás começa em "Voltar"; as demais, no botão de confirmar.
        dialog.querySelector<HTMLElement>(r.danger ? "[data-cancel]" : "[data-confirm]")?.focus();
      });
    };
    return () => {
      open = null;
    };
  }, []);

  function answer(ok: boolean) {
    request?.resolve(ok);
    ref.current?.close();
  }

  const danger = request?.danger ?? false;
  const Icon = danger ? TriangleAlert : CircleHelp;
  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-labelledby="confirm-message"
      onClose={() => request?.resolve(false)}
      onClick={(e) => e.target === e.currentTarget && answer(false)}
      className="confirm-dialog m-auto w-[calc(100%-2rem)] max-w-md rounded-lg bg-white p-0 text-slate-900 shadow-xl"
    >
      {request && (
        <div className="p-6">
          <div className="flex gap-4">
            <span
              className={cx(
                "grid size-10 shrink-0 place-items-center rounded-full",
                danger ? "bg-red-50 text-red-600" : "bg-emerald-50 text-emerald-700",
              )}
            >
              <Icon className="size-5" aria-hidden />
            </span>
            <p id="confirm-message" className="pt-2 leading-relaxed">
              {request.message}
            </p>
          </div>
          <div className="mt-6 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => answer(false)} data-cancel>
              Voltar
            </Button>
            <Button type="button" variant={danger ? "danger" : "primary"} onClick={() => answer(true)} data-confirm>
              {request.confirmLabel ?? "Confirmar"}
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}

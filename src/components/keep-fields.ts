import { startTransition, type FormEvent } from "react";

/**
 * Para `onSubmit` de formulário com caixas de marcar controladas. O React limpa o formulário depois de cada
 * ação, e com um erro na tela as marcações sumiriam. Enviando por aqui, o que a pessoa preencheu fica.
 */
export function keepFields(action: (form: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(() => action(form));
  };
}

/** Roda uma vez, quando o servidor sobe. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await (await import("./server/startup")).prepareServer();
}

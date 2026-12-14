/**
 * `load` meteen uitvoeren en daarna elke `ms`, maar alleen zolang de app in beeld is: met het scherm uit of
 * een ander tabblad open kost dat alleen data en batterij. Bij terugkomen meteen verversen als het tijd is.
 * Geeft een functie terug om te stoppen.
 */
export function pollWhileVisible(load: () => void, ms: number): () => void {
  let last = 0;
  const run = () => {
    last = Date.now();
    load();
  };
  run();
  const timer = setInterval(() => !document.hidden && run(), ms);
  const onVisible = () => !document.hidden && Date.now() - last >= ms && run();
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

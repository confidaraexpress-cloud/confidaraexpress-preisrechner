/** `ref` für das erste Feld einer Seite: Cursor hinein, ohne die Seite zu bewegen. `autoFocus` rollt ein Feld unter dem
 *  Bildrand erst ins Bild, danach rollt ScrollToTop wieder nach oben: auf dem Telefon ein sichtbarer Sprung beim Laden. */
export const fokusOhneScroll = (el) => el?.focus({ preventScroll: true });

/** True while any modal dialog / drawer / menu is open: screen shortcuts must not fire underneath it. */
export function overlayOpen(): boolean {
  return document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]') !== null;
}

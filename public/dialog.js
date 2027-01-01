// Kurze Meldungen und der eine Dialog, in dem alle Rückfragen und Fenster erscheinen.
import { $, html, put } from './html.js';
import { I } from './icons.js';
import { tr } from './text.js';

let toastTimer;
export function toast(msg, action, ms = 5500) {
  put($('#toast'), html`<span>${msg}</span>${action}`);
  const el = $('#toast'); el.classList.add('on');
  if (el.showPopover) { if (el.matches(':popover-open')) el.hidePopover(); el.showPopover(); } // liegt so über Dialogen
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), ms);
}

let closed = Promise.resolve(''); // womit der zuletzt geöffnete Dialog geschlossen wurde
/**
 * Öffnet den Dialog; ist noch einer offen, wird er vorher geschlossen. `x` zeigt den Knopf zum Schließen, `plain` lässt den Rand weg.
 * `closed` im Ergebnis liefert, womit er geschlossen wurde: 'ok' oder ''.
 */
export async function openDialog({ title, body, footer, x = false, plain = false }) {
  const d = $('#modal');
  do { d.close(); await closed; } while (d.open); // „close“ kommt verzögert und träfe sonst schon den nächsten Inhalt
  put(d, html`<div class="dlg"><header><h2>${title}</h2>${x && html`<button class="fav" data-act="modal-close" aria-label="${tr('Schließen')}">${I.x}</button>`}</header>
    ${plain ? body : html`<div class="scroll">${body}</div>`}${footer && html`<footer>${footer}</footer>`}</div>`);
  d.returnValue = '';
  closed = new Promise((done) => { d.addEventListener('close', () => done(d.returnValue), { once: true }); });
  d.showModal();
  return { closed };
}
/** Rückfrage; liefert false oder { checked }. */
export async function ask({ title, body, ok, check }) {
  const dialog = await openDialog({
    title, body: html`${body}${check && html`<label class="check"><input type="checkbox" id="askcheck" checked> ${check}</label>`}`,
    footer: html`<button class="btn" data-act="modal-close">${tr('Abbrechen')}</button><button class="btn pri" data-act="modal-ok">${ok}</button>`,
  });
  return await dialog.closed === 'ok' && { checked: !!$('#askcheck')?.checked };
}

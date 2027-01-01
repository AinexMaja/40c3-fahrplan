import { Html } from './html.js';

const icon = (d) => new Html(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`);
export const I = {
  plan: icon('<path d="M3 4h18v3H3zM3 10.5h12v3H3zM3 17h18v3H3z"/>'),
  star: icon('<path d="M12 1l3.2 7.8L23 12l-7.8 3.2L12 23l-3.2-7.8L1 12l7.8-3.2z"/>'),
  starO: icon('<path class="line" d="M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/>'),
  key: icon('<path d="M1 6h12v12H1zm3 3v6h6V9zM13 10.500h10V17h-3v-3.500h-2V16h-3v-2.500h-2z" fill-rule="evenodd"/>'),
  eyes: icon('<path fill-rule="evenodd" d="M6.500 6a6 6 0 100 12 6 6 0 000-12zm0 3a3 3 0 110 6 3 3 0 010-6zM17.500 6a6 6 0 100 12 6 6 0 000-12zm0 3a3 3 0 110 6 3 3 0 010-6z"/>'),
  delta: icon('<path d="M2 7h13V3l7 5.500-7 5.500v-4H2zM22 17.500H9V21l-7-5 7-4v2.500h13z"/>'),
  gear: icon('<path fill-rule="evenodd" d="M10 2h4v3h2l2-2 3 3-2 2v2h3v4h-3v2l2 2-3 3-2-2h-2v3h-4v-3H8l-2 2-3-3 2-2v-2H2v-4h3V8L3 6l3-3 2 2h2zM12 8.500a3.500 3.500 0 100 7 3.500 3.500 0 000-7z"/>'),
  rec: icon('<path d="M1 5h15v5l7-4v12l-7-4v5H1z"/>'),
  norec: icon('<path fill-rule="evenodd" d="M1 5h15v5l7-4v12l-7-4v5H1zm2.500 2.500v9h10v-9z"/><path class="line" d="M2 22L21 2"/>'),
  play: icon('<path d="M4 2l18 10L4 22z"/>'),
  find: icon('<path class="line" d="M4 4h11v11H4zM15 15l6 6"/>'),
  heart: icon('<path d="M3 4h6v2h2v2h2V6h2V4h6v2h2v7h-2v2h-2v2h-2v2h-2v2h-2v2h-2v-2H9v-2H7v-2H5v-2H3v-2H1V6h2z"/>'),
  dots: icon('<path d="M10 3h4v4h-4zM10 10h4v4h-4zM10 17h4v4h-4z"/>'),
  check: icon('<path class="line" d="M3 12l6 6L21 5"/>'),
  back: icon('<path class="line" d="M11 4l-8 8 8 8M3 12h19"/>'),
  pin: icon('<path fill-rule="evenodd" d="M8 1h8v2h3v3h2v7h-2v3h-2v3h-2v2h-2v2h-2v-2H9v-2H7v-3H5v-3H3V6h2V3h3zm1.500 6v5h5V7z"/>'),
  share: icon('<path class="line" d="M12 15V3M7 8l5-5 5 5M8 11H4v10h16V11h-4"/>'),
  note: icon('<path class="line" d="M4 20l1-5L16 4l4 4L9 19zM13 7l4 4"/>'),
  inbox: icon('<path class="line" d="M12 3v12M7 10l5 5 5-5M8 17H4v4h16v-4h-4"/>'),
  x: icon('<path class="line" d="M4 4l16 16M20 4L4 20"/>'),
};

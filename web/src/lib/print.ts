import { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const baseCss = `
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Segoe UI", Roboto, Arial, sans-serif; color: #000; }
  table { width: 100%; border-collapse: collapse; }
  .r { text-align: right; } .c { text-align: center; } .b { font-weight: 700; } .muted { color: #444; }
  .num { font-variant-numeric: tabular-nums; }
`;

/** 80 mm thermal receipt printer */
export const receiptCss = `
  @page { size: 80mm auto; margin: 3mm; }
  body { width: 74mm; font-size: 11.5px; line-height: 1.35; }
  h1 { font-size: 16px; margin: 0 0 2px; text-align: center; }
  .head { text-align: center; margin-bottom: 6px; }
  .logo { display: block; margin: 0 auto 4px; width: 38mm; filter: grayscale(1) contrast(1.4); }
  hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
  td { padding: 1px 0; vertical-align: top; }
  .total td { font-size: 15px; font-weight: 700; padding-top: 4px; }
  .note { text-align: center; margin-top: 8px; }
  .stamp { text-align: center; font-weight: 700; border: 1px solid #000; padding: 3px; margin: 6px 0; }
`;

/** A4 report */
export const reportCss = `
  @page { size: A4; margin: 12mm 10mm; }
  body { font-size: 10.5px; }
  h1 { font-size: 18px; margin: 0; } h2 { font-size: 13px; margin: 14px 0 4px; border-bottom: 1.5px solid #000; padding-bottom: 2px; }
  th, td { padding: 3px 4px; border-bottom: 1px solid #ccc; text-align: left; vertical-align: top; }
  th { background: #eee; font-size: 9.5px; text-transform: uppercase; }
  .grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; }
  .box { border: 1px solid #999; padding: 6px; }
  .big { font-size: 16px; font-weight: 700; }
  .sub td { font-size: 9.5px; color: #333; border-bottom: none; padding-top: 0; }
  tr { page-break-inside: avoid; }
`;

/** Print a React element through a hidden iframe (no pop-up needed). */
export function printElement(element: ReactElement, css: string, title = 'Druck') {
  const html = renderToStaticMarkup(element);
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument!;
  doc.open();
  doc.write(`<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${title}</title><style>${baseCss}${css}</style></head><body>${html}</body></html>`);
  doc.close();
  const go = () => {
    iframe.contentWindow!.focus();
    iframe.contentWindow!.print();
    setTimeout(() => iframe.remove(), 2000);
  };
  const imgs = Array.from(doc.images);
  if (imgs.length === 0) setTimeout(go, 50);
  else Promise.all(imgs.map((i) => (i.complete ? Promise.resolve() : new Promise((r) => { i.onload = r; i.onerror = r; })))).then(go);
}

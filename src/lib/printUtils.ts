// Thermal Receipt 80mm Full-Width Print Utility
// Uses true 80mm CSS layout (302px @ 96 DPI / ~72mm printable width) without double zoom/transform clipping

export function printHtml(htmlContent: string, title: string, zoomScale: number = 1.0) {
  let bodyContent = htmlContent;
  let styleContent = '';

  const styleMatch = htmlContent.match(/<style>([\s\S]*?)<\/style>/i);
  if (styleMatch) {
    styleContent = styleMatch[1];
  }

  const bodyMatch = htmlContent.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch) {
    bodyContent = bodyMatch[1];
  }

  const styles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
    .map((el) => el.outerHTML)
    .join('\n');

  // Clamp zoomScale safely so content never expands past the 72mm printable width of an 80mm roll
  const safeScale = Math.min(Math.max(zoomScale || 1.0, 0.65), 1.0);
  const printableWidthMm = 72; // Standard 72mm printhead width on 80mm thermal paper

  const fullHtml = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <base href="${window.location.origin}/">
    <title>${title}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    ${styles}
    <style>
      /* Universal Reset & 80mm Thermal Print Constraints */
      *, *:before, *:after {
        box-sizing: border-box !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }

      @page {
        size: 80mm auto;
        margin: 0mm !important;
      }

      html, body {
        width: ${printableWidthMm}mm !important;
        max-width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        color: #000000 !important;
        font-family: Arial, Helvetica, sans-serif !important;
        line-height: 1.25 !important;
        overflow-x: hidden !important;
      }

      @media print {
        @page {
          size: 80mm auto;
          margin: 0mm !important;
        }

        html, body {
          width: 100% !important;
          max-width: ${printableWidthMm}mm !important;
          margin: 0 !important;
          padding: 0 !important;
          background: #ffffff !important;
          color: #000000 !important;
          font-family: Arial, Helvetica, sans-serif !important;
          line-height: 1.25 !important;
          overflow: visible !important;
          zoom: 1 !important;
          transform: none !important;
          -webkit-transform: none !important;
        }

        .receipt-page {
          width: 100% !important;
          max-width: ${printableWidthMm}mm !important;
          margin: 0 !important;
          padding: 0 !important;
          page-break-inside: avoid !important;
          break-inside: avoid !important;
          page-break-after: always !important;
          break-after: page !important;
          box-sizing: border-box !important;
        }

        .receipt-page:last-child,
        .receipt-page.receipt-page-last {
          page-break-after: avoid !important;
          break-after: avoid !important;
        }

        .receipt-content-wrapper,
        .thermal-full-width {
          width: 100% !important;
          max-width: ${printableWidthMm}mm !important;
          margin: 0 !important;
          padding: 1.5mm 2mm !important;
          box-sizing: border-box !important;
          background-color: #ffffff !important;
          color: #000000 !important;
          overflow: visible !important;
          ${safeScale < 1.0 ? `transform: scale(${safeScale}) !important; -webkit-transform: scale(${safeScale}) !important; transform-origin: top left !important; -webkit-transform-origin: top left !important;` : ''}
        }

        .receipt-cutter-spacer {
          display: block !important;
          min-height: 36mm !important;
          height: 36mm !important;
          width: 100% !important;
          clear: both !important;
          margin: 0 !important;
          padding: 0 !important;
        }

        table {
          width: 100% !important;
          max-width: 100% !important;
          border-collapse: collapse !important;
          table-layout: auto !important;
          box-sizing: border-box !important;
        }

        img, svg {
          max-width: 100% !important;
          height: auto !important;
        }
      }

      /* Screen Rendering fallback when previewed */
      @media screen {
        html, body {
          width: ${printableWidthMm}mm !important;
          margin: 0 auto !important;
          background: #ffffff !important;
          color: #000000 !important;
          font-family: Arial, Helvetica, sans-serif !important;
        }
        .receipt-page, .receipt-content-wrapper {
          width: 100% !important;
          max-width: 100% !important;
          margin: 0 auto !important;
          box-sizing: border-box !important;
        }
      }

      ${styleContent}
    </style>
  </head>
  <body>
    ${bodyContent}
  </body>
</html>`;

  // Hidden In-Page iFrame sized to true 80mm thermal CSS width (~302px @ 96 DPI)
  const iframeId = 'pos-thermal-print-frame';
  const existingIframe = document.getElementById(iframeId);
  if (existingIframe && existingIframe.parentNode) {
    existingIframe.parentNode.removeChild(existingIframe);
  }

  const iframe = document.createElement('iframe');
  iframe.id = iframeId;
  iframe.style.position = 'fixed';
  iframe.style.left = '-9999px';
  iframe.style.top = '0';
  iframe.style.width = '302px';
  iframe.style.height = '1200px';
  iframe.style.border = 'none';
  iframe.style.zIndex = '-9999';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    console.error('[Print] Unable to access print iframe document');
    return;
  }

  doc.open();
  doc.write(fullHtml);
  doc.close();

  // Give resources, fonts, and QR code SVG a brief moment to render before calling print
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (err) {
      console.error('[Print] Execution failed:', err);
    } finally {
      // Retain iframe for 8 seconds to allow print spooler transmission, then clean up
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 8000);
    }
  }, 450);
}

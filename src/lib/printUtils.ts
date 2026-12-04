// Thermal Receipt Full-Sheet Edge-to-Edge Print Utility
// Uses native 100% printer paper width (no hardcoded 72mm cap, no double zoom/transform clipping)

export function printHtml(htmlContent: string, title: string, widthScale: number = 1.0) {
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

  // Clamp widthScale safely between 65% and 100% of the printable sheet width
  const safeScale = Math.min(Math.max(widthScale || 1.0, 0.65), 1.0);
  const widthPercent = Math.round(safeScale * 100);

  const fullHtml = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <base href="${window.location.origin}/">
    <title>${title}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
      /* Universal Reset & Full-Sheet Thermal Print Constraints */
      *, *:before, *:after {
        box-sizing: border-box !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }

      @page {
        margin: 0mm !important;
      }

      html, body {
        width: 100% !important;
        max-width: 100% !important;
        min-width: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        color: #000000 !important;
        font-family: Arial, Helvetica, sans-serif !important;
        line-height: 1.25 !important;
        zoom: 1 !important;
        transform: none !important;
        -webkit-transform: none !important;
      }

      @media print {
        @page {
          margin: 0mm !important;
        }

        html, body {
          width: 100% !important;
          max-width: 100% !important;
          min-width: 0 !important;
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
          max-width: 100% !important;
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
          width: ${widthPercent}% !important;
          max-width: ${widthPercent}% !important;
          margin: 0 auto !important;
          padding: 1mm 1.5mm !important;
          box-sizing: border-box !important;
          background-color: #ffffff !important;
          color: #000000 !important;
          overflow: visible !important;
          zoom: 1 !important;
          transform: none !important;
          -webkit-transform: none !important;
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

      @media screen {
        html, body {
          width: 100% !important;
          margin: 0 auto !important;
          background: #ffffff !important;
          color: #000000 !important;
          font-family: Arial, Helvetica, sans-serif !important;
        }
        .receipt-page, .receipt-content-wrapper {
          width: ${widthPercent}% !important;
          max-width: ${widthPercent}% !important;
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

  // Hidden In-Page iFrame using full available width so print engine maps 100% to thermal roll width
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
  iframe.style.width = '100%';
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

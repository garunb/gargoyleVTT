'use strict';
// Lê o PDF numa thread separada, para que um arquivo pesado não trave a partida.
const { parentPort, workerData } = require('worker_threads');
const pdfImporter = require('./importar-ficha-pdf.js');
try {
  const sheet = pdfImporter.parsePdfSheet(Buffer.from(workerData.bytes), workerData.name);
  parentPort.postMessage({ ok: true, sheet });
} catch (err) {
  parentPort.postMessage({ ok: false, error: err && err.constructor === Error ? err.message : 'Falha ao importar ficha.' });
}

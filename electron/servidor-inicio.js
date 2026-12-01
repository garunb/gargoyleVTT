'use strict';
// Inicia o servidor original do VTT (app/servidor.js) sem alterá-lo.
// O servidor procura o link público no arquivo ".garu-public-url" dentro da pasta do app,
// que pode ser somente leitura depois de instalado. Aqui essa leitura é desviada
// para um arquivo na pasta de dados do usuário, informado pelo processo principal.
const fs = require('fs');
const path = require('path');

const target = process.env.GARU_PUBLIC_URL_FILE;
const originalRead = fs.readFileSync;
fs.readFileSync = function (file, ...rest) {
  if (target && typeof file === 'string' && path.basename(file) === '.garu-public-url') file = target;
  return originalRead.call(this, file, ...rest);
};

require(path.join(__dirname, '..', 'app', 'servidor.js'));

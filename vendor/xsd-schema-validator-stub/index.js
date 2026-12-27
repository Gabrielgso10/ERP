"use strict";

// A lib fiscal (@nfewizard/shared) importa este pacote, mas só o usa quando a validação de
// schema está configurada como "Java". O ERP configura "validateSchemaJsBased"
// (src/server/fiscal/clients.ts), então esta função não deveria ser chamada. Se for, devolve
// um erro claro em vez de exigir JDK na instalação.
function validateXML(_xml, _schema, callback) {
  const err = new Error(
    "Validação XSD via Java desativada neste projeto. Configure lib.useForSchemaValidation = 'validateSchemaJsBased'.",
  );
  if (typeof callback === "function") return callback(err);
  throw err;
}

module.exports = { validateXML };

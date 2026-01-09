const DocumentIntelligence = require("@azure-rest/ai-document-intelligence").default;
const {
  getLongRunningPoller,
  isUnexpected
} = require("@azure-rest/ai-document-intelligence");




async function obtenerTextoDeImagen(urlImagen) {

  const modelId = "dniFrenteDorso_v1"
  const endpoint = "https://documentosia.cognitiveservices.azure.com/" //"YOUR_FORM_RECOGNIZER_ENDPOINT";
  const key = "" //"YOUR_FORM_RECOGNIZER_KEY";

  if (!endpoint || !key) throw new Error("Faltan AZURE_DI_ENDPOINT o AZURE_DI_KEY");

  const client = DocumentIntelligence(endpoint, { key });

  const initial = await client
    .path("/documentModels/{modelId}:analyze", modelId)
    .post({ contentType: "application/json", body: { urlSource: urlImagen } });

  if (isUnexpected(initial)) throw new Error(JSON.stringify(initial.body.error));

  const poller = getLongRunningPoller(client, initial);
  const { body } = await poller.pollUntilDone();

  const doc = body?.analyzeResult?.documents?.[0];
  if (!doc) throw new Error("No se devolvió ningún documento");

  const out = {};
  for (const [campo, info] of Object.entries(doc.fields ?? {})) {
    const val =
      info.valueString ??
      info.valueNumber ??
      info.valueDate   ??
      info.valueTime;
    if (val !== undefined && val !== null) out[campo] = val;
  }
  return out;
}

module.exports = { obtenerTextoDeImagen };
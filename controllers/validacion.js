const axios = require('axios');
const { armaReturn} = require("../helpers/funciones");
const {validacionStart_DB, validacionAddData_DB, validacionEnd_DB} = require("../dataBase/validacion");

const DocumentIntelligence = require("@azure-rest/ai-document-intelligence").default;
const {
  getLongRunningPoller,
  isUnexpected
} = require("@azure-rest/ai-document-intelligence");


//***** agragar ruta de inicializacion de registro de verificacion , crea el registro de mongo en blanco y retorna el ID  */

const validacionStart = async (req = request,res = response) => {
  try{


      console.log("validacionStart",req.body.sesionToken._id, ' --- ', req.body.sesionToken.coleccion)
      const resultado = await validacionStart_DB(req.body.sesionToken.urlMongo,req.body.sesionToken._id,req.body.sesionToken.coleccion);
      if(!resultado){
          res.status(500);
          let rtaReturn = await armaReturn(510,'error interno en el servidor','')
          return res.json(rtaReturn)
          //return res.json({inStatus:400,msg: 'error agregando el scope'});           
      }
      let rtaReturn = await armaReturn(200,'ok',{ "idValidacion" : resultado.idValidacion },'')
      return res.json(rtaReturn)
  }catch(error){
      console.log(error)  
      let rtaReturn = await armaReturn(500,'error interno en el servidor','')
      return res.json(rtaReturn)
  }
}

const validacionEnd = async (req = request,res = response) => {
  try{
      const { idValidacion, data } = req.body;
      if (!idValidacion) {
        res.status(400);
        let rtaReturn = await armaReturn(400, 'Faltan datos o datos no validos para realizar la consulta', '')
        return res.json(rtaReturn)
    }
      const resultado = await validacionEnd_DB(idValidacion,req.body.sesionToken.urlMongo,
                                               req.body.sesionToken.idColeccion,
                                               req.body.sesionToken.coleccion, data );

      if(!resultado){
          res.status(500);
          let rtaReturn = await armaReturn(510,'error interno en el servidor','')
          return res.json(rtaReturn)
          //return res.json({inStatus:400,msg: 'error agregando el scope'});           
      }
      let rtaReturn = await armaReturn(200,'ok',{ "idValidacion" : resultado.idValidacion },'')
      return res.json(rtaReturn)
  }catch(error){
      let rtaReturn = await armaReturn(500,'error interno en el servidor','')
      return res.json(rtaReturn)
  }
}

// const validacionDNI = async (req = request,res = response) => {
//   try{
//     let resultado = null;
//     const { idValidacion,imagenFrenteDNI,imagenDorsoDNI } = req.body;
//     if (!idValidacion || !imagenFrenteDNI || !imagenDorsoDNI) {
//       res.status(400);
//       let rtaReturn = await armaReturn(400, 'Faltan datos o datos no validos para realizar la consulta', '')
//       return res.json(rtaReturn)
//     }
//     const textoFrente = await obtenerTextoDeImagen('frente',imagenFrenteDNI);
//     if(!textoFrente){
//        let rtaReturn = await armaReturn(404,'no se pudo extraer datos del frente del DNI','')
//        return res.json(rtaReturn)
//     }

//     resultado = await validacionAddData_DB(idValidacion,req.body.sesionToken.urlMongo,textoFrente );

//     if(!resultado){
//        res.status(500);
//        let rtaReturn = await armaReturn(500,'no se pudo guardar los datos rexuperados del frente del DNI','')
//        return res.json(rtaReturn)
//        //return res.json({inStatus:400,msg: 'error agregando el scope'});           
//     }
//     resultado = null;

//     const textoDorso = await obtenerTextoDeImagen('dorso',imagenDorsoDNI);
//     if(!textoDorso){
//         let rtaReturn = await armaReturn(404,'no se pudo extraer datos del dorso del DNI','')
//         return res.json(rtaReturn)
//     }
//     resultado = await validacionAddData_DB(idValidacion,req.body.sesionToken.urlMongo,textoDorso );

//     if(!resultado){
//         res.status(500);
//         let rtaReturn = await armaReturn(500,'no se pudo guardar los datos rexuperados del dorso del DNI','')
//         return res.json(rtaReturn)
//         //return res.json({inStatus:400,msg: 'error agregando el scope'});           
//     }
//     let rtaReturn = await armaReturn(200,'ok',{ "idValidacion": idValidacion, "textoFrente" : textoFrente, "textoDorso" : textoDorso },'')
//     return res.json(rtaReturn)

//   }catch(error){
//       let rtaReturn = await armaReturn(500,'error interno en el servidor','')
//       return res.json(rtaReturn)
//   }
// }



// Retry helper
async function conRetry(fn, intentos = 2, delay = 2000) {
    for (let i = 0; i <= intentos; i++) {
        try {
            const resultado = await fn();
            if (resultado !== null) return resultado;
            console.warn(`⚠️ Intento ${i + 1} fallido. Reintentando...`);
        } catch (error) {
            console.error(`❌ Error en intento ${i + 1}:`, error.message);
        }
        if (i < intentos) await new Promise(r => setTimeout(r, delay));
    }
    return null;
}

// Función principal
const validacionDNI = async (req = request, res = response) => {
    try {
        const { idValidacion, imagenFrenteDNI, imagenDorsoDNI } = req.body;

        if (!idValidacion || !imagenFrenteDNI || !imagenDorsoDNI) {
            return res.status(400).json(await armaReturn(400, 'Faltan datos o datos no válidos', ''));
        }
        // Reconoce si las imagenes enviadas son las de un DNI frente y dorso
        const rtaMicroServicioDNI =  await microServicioDNI(imagenFrenteDNI, imagenDorsoDNI, process.env.BASE_PATH_PUBLICO_Y_PRIVADO);
        if(rtaMicroServicioDNI["error"]){
            return res.status(400).json(await armaReturn(400, rtaMicroServicioDNI["error"] , ''));
        }
        if (rtaMicroServicioDNI["dni_dorso"]["encontrado"] === false || rtaMicroServicioDNI["dni_frente"]["encontrado"] === false ){
            let ErrorDNI = "No pudimos reconcocer que las fotos enviadas correspondan a un Documento Nacional de Identidad (DNI), por favor verifique que las imagenes sean correctas y vuelva a intentarlo.";
            return res.status(400).json(await armaReturn(400, ErrorDNI , ''));
        }
        // extrae los textos de las imagenes enviadas
        const [textoFrente, textoDorso] = await Promise.all([
            conRetry(() => obtenerTextoDeImagen(imagenFrenteDNI)),
            conRetry(() => obtenerTextoDeImagen(imagenDorsoDNI))
        ]);

        console.log("Texto extraído del frente:", textoFrente);
        console.log("Texto extraído del dorso:", textoDorso);

        if (!textoFrente) {
            return res.json(await armaReturn(404, 'No se pudo extraer datos del frente del DNI', ''));
        }

        const resultadoFrente = await validacionAddData_DB(idValidacion, req.body.sesionToken.urlMongo, textoFrente);
        if (!resultadoFrente) {
            return res.json(await armaReturn(500, 'Error guardando datos del frente', ''));
        }

        if (!textoDorso) {
            return res.json(await armaReturn(404, 'No se pudo extraer datos del dorso del DNI', ''));
        }

        const resultadoDorso = await validacionAddData_DB(idValidacion, req.body.sesionToken.urlMongo, textoDorso);
        if (!resultadoDorso) {
            return res.json(await armaReturn(500, 'Error guardando datos del dorso', ''));
        }

        return res.json(await armaReturn(200, 'ok', {
            idValidacion,
            textoFrente,
            textoDorso
        }, ''));

    } catch (error) {
        console.error("❌ Error en validacionDNI:", error);
        return res.json(await armaReturn(500, 'Error interno del servidor', ''));
    }
};

// async function obtenerTextoDeImagen(lado, imagen) {
//     try {
//         let contextoLlama = "";

//         if (lado === 'frente') {
//             contextoLlama = "Extrae todo el texto de la imagen.\n" +
//                 "No describas la imagen ni añadas texto extra.\n" +
//                 "Devuelve únicamente los textos en la imagen respetando todo como texto y en este formato:\n" +
//                 "{'Apellido': '', 'Nombre': '', 'Sexo': '', 'Nacionalidad': '', 'Ejemplar': ''," +
//                 "'Fecha de nacimiento': '', 'Fecha de emisión': '', 'Fecha de vencimiento': ''," +
//                 "'Trámite N°': '', 'Documento': '' } " +
//                 "Si no encontras alguno de los Key anteriores no se debe devolver nada para ese key.";
//         }

//         if (lado === 'dorso') {
//             contextoLlama = "Extrae todo el texto de la imagen.\n" +
//                 "No describas la imagen ni añadas texto extra.\n" +
//                 "Devuelve únicamente los textos en la imagen respetando todo como texto y en este formato:\n" +
//                 "{'DOMICILIO': '', 'CUIL': '', 'LUGAR DE NACIMIENTO': ''} " +
//                 "IMPORTANTE: el valor del key 'DOMICILIO' debe ser el domicilio completo, incluyendo la localidad y provincia. " +
//                 "El valor del key 'CUIL' debe ser el CUIL completo, incluyendo solo números y guiones. " +
//                 "En el caso que no se cumpla este criterio, no se debe devolver ese key.";
//         }

//         const response = await axios.post(
//             'https://api.groq.com/openai/v1/chat/completions',
//             {
//                 //model: "llama-3.2-11b-vision-preview",
//                 model:"meta-llama/llama-4-scout-17b-16e-instruct",
//                 messages: [
//                     {
//                         role: "user",
//                         content: [
//                             { type: "text", text: contextoLlama },
//                             { type: "image_url", image_url: { url: imagen } }
//                         ]
//                     }
//                 ],
//                 temperature: 0,
//                 top_p: 1,
//                 stream: false
//             },
//             {
//                 headers: {
//                     'Authorization': `Bearer ${apiKey}`,
//                     'Content-Type': 'application/json'
//                 },
//                 timeout: 60000
//             }
//         );

//         const contentString = response.data?.choices?.[0]?.message?.content;
//         if (!contentString) {
//             console.error("⚠️ Respuesta malformada de Groq:", response.data);
//             return null;
//         }

//         const fixedString = contentString.replace(/'/g, '"');
//         let jsonObject = null;

//         try {
//             jsonObject = JSON.parse(fixedString);
//         } catch (err) {
//             console.error("❌ Error al parsear JSON:", err.message);
//             console.log("Texto recibido:", contentString);
//             return null;
//         }

//         return jsonObject;

//     } catch (error) {
//         if (error.response) {
//             console.error("🛑 Error HTTP:", error.response.status);
//             console.error("📦 Detalle:", error.response.data);
//         } else {
//             console.error("❌ Error inesperado:", error.message);
//         }
//         return null;
//     }
// }


// async function obtenerTextoDeImagen(lado,imagen) {
//   try {
//       let contextoLlama = null
//       if(lado === 'frente'){
//          contextoLlama = "Extrae todo el texto de la imagen.\n" +
//                          "No describas la imagen ni añadas texto extra.\n" +
//                          "Devuelve únicamente los textos en la imagen respetando todo como texto y en este formato:\n" +
//                          "{'Apellido': '', 'Nombre': '', 'Sexo': '', 'Nacionalidad': '', 'Ejemplar': ''," + 
//                          "'Fecha de nacimiento': '', 'Fecha de emisión': '', 'Fecha de vencimiento': ''," + 
//                          "'Trámite N°': '', 'Documento': '' } "+
//                          "Si no encontras alguno de los Key anteriores no se debe devolver nada para ese key" 

//       }
//       if(lado === 'dorso'){
//          contextoLlama = "Extrae todo el texto de la imagen.\n" +
//                          "No describas la imagen ni añadas texto extra.\n" +
//                          "Devuelve únicamente los textos en la imagen respetando todo como texto y en este formato:\n" +
//                          "{'DOMICILIO': '', 'CUIL': '','LUGAR DE NACIMIENTO': ''} " +
//                          "IMPORTANTE: el valor del key 'DOMICILIO' debe ser el domicilio completo, incluyendo la localidad y provincia." +
//                          "y el valor del key 'CUIL' debe ser el CUIL completo, incluyendo solo números y guiones." +
//                          "En el caso que no se cumpla este criterio no se debe devolver '' para ese key"
//       }
//       const response = await axios.post(
//           'https://api.groq.com/openai/v1/chat/completions',
//           {
//               model: "llama-3.2-11b-vision-preview",
//               messages: [
//                   {
//                       role: "user",
//                       content: [
//                           {
//                               type: "text",
//                               text: `${contextoLlama}`
//                           },
//                           {
//                               type: "image_url",
//                               image_url: {
//                                   url: `${imagen}`
//                               }
//                           }
//                       ]
//                   }
//               ],
//               temperature: 0,
//               top_p: 1,
//               stream: false
//           },
//           {
//               headers: {
//                   'Authorization': `Bearer ${apiKey}`,
//                   'Content-Type': 'application/json'
//               }
//           }
//       );
//       // Extraer el contenido de la respuesta
//       const contentString = response.data.choices[0].message.content;
//       const fixedString = contentString.replace(/'/g, '"'); // Reemplaza comillas simples por dobles
//       let jsonObject = null;
//       try {
//           jsonObject = JSON.parse(fixedString);
//       } catch (error) {
//           return null;
//       }

//       return jsonObject;

//   } catch (error) {
//       return null
//   }
// }

const validacionRostros = async (req = request,res = response) => {
    try {
        
        const { idValidacion,selfie_cerca,selfie_lejos,vida_arriba,vida_abajo,dni } = req.body;
        if (!idValidacion || !selfie_cerca || !selfie_lejos || !vida_arriba || !vida_abajo || !dni) {
           res.status(400);
           let rtaReturn = await armaReturn(400, 'Faltan datos o datos no validos para realizar la consulta', '')
           return res.json(rtaReturn)
        }
        const rta = await microServicio(selfie_cerca,selfie_lejos,vida_arriba,vida_abajo,dni);
        if(!rta){
            let rtaReturn = await armaReturn(404,'no se pudo comparar los rostros','')
            return res.json(rtaReturn)
        }

        if(rta.error){
            let rtaReturn = await armaReturn(400,rta.error,'')
            return res.json(rtaReturn)
        }
        
        let resultado = await validacionEnd_DB(idValidacion,req.body.sesionToken.urlMongo, rta );

        if(!resultado){
             res.status(500);
             let rtaReturn = await armaReturn(500,'no se pudo guardar los datos rexuperados del dorso del DNI','')
             return res.json(rtaReturn)
             //return res.json({inStatus:400,msg: 'error agregando el scope'});           
        }
        if (rta.resultado === 'ok'){
             rta = { ...rta, "idValidacion": idValidacion }
        }
        let rtaReturn = await armaReturn(200,'ok',{ ...rta  },'')
     return res.json(rtaReturn)
      
    } catch (error) {
        let rtaReturn = await armaReturn(500,'error interno en el servidor','')
        return res.json(rtaReturn)
         
    }
}

const microServicio = async(selfie_cerca,selfie_lejos,vida_arriba,vida_abajo,dni)=>{
    try {
        selfie_cerca = modificarURL(selfie_cerca);
        selfie_lejos = modificarURL(selfie_lejos);
        vida_arriba = modificarURL(vida_arriba);
        vida_abajo = modificarURL(vida_abajo);


        dni = modificarURL(dni);
        // selfie_cerca = selfie_cerca.replace("https://api.cdmisiones.net.ar","http://127.0.0.1:8003");
        // selfie_lejos = selfie_lejos.replace("https://api.cdmisiones.net.ar","http://127.0.0.1:8003");
        // dni = dni.replace("https://api.cdmisiones.net.ar","http://127.0.0.1:8003");
        const response = await axios.post(
            'http://127.0.0.1:5005/validate',

            {
                "selfie_cerca":`${selfie_cerca}`,
                "selfie_lejos":`${selfie_lejos}`,
                "vida_arriba":`${vida_arriba}`,
                "vida_abajo":`${vida_abajo}`,
                "dni":`${dni}`
            },
            {
                headers: {
                     'Content-Type': 'application/json'
                }
            }
        );
        return response.data;
    } catch (error) {
        return null
    }
}

const microServicioDNI = async(dni_frente,dni_dorso,pathFiles)=>{
    try {
        dni_frente = modificarURL(dni_frente);
        dni_dorso = modificarURL(dni_dorso);
        path_files = pathFiles;
        // selfie_cerca = selfie_cerca.replace("https://api.cdmisiones.net.ar","http://127.0.0.1:8003");
        // selfie_lejos = selfie_lejos.replace("https://api.cdmisiones.net.ar","http://127.0.0.1:8003");
        // dni = dni.replace("https://api.cdmisiones.net.ar","http://127.0.0.1:8003");
        const response = await axios.post(
            'http://127.0.0.1:5005/dni',

            {
                "dni_frente":`${dni_frente}`,
                "dni_dorso":`${dni_dorso}`,
                "path_files":`${process.env.BASE_PATH_PUBLICO_Y_PRIVADO}`
            },
            {
                headers: {
                     'Content-Type': 'application/json'
                }
            }
        );
        return response.data;
    } catch (error) {
        return null
    }
}

async function obtenerTextoDeImagen(urlImagen) {

  const modelId = "dniFrenteDorso_v1"
  const endpoint = "https://documentosia.cognitiveservices.azure.com/" //"YOUR_FORM_RECOGNIZER_ENDPOINT";
  const key = "" //"YOUR_FORM_RECOGNIZER_KEY";




  const RENOMBRE = {
    dni:               "Documento",
    nombre:            "Nombre",
    apellido:          "Apellido",
    sexo:              "Sexo",
    nacionalidad:      "Nacionalidad",
    ejemplar:          "Ejemplar",
    fecha_nacimiento:  "Fecha de nacimiento",
    fecha_emision:     "Fecha de emisión",
    fecha_vencimiento: "Fecha de vencimiento",
    numero_tramite:    "Trámite N",
    cuil:              "CUIL",
    domicilio:         "DOMICILIO",
    lugar_nacimiento:  "LUGAR DE NACIMIENTO"
  };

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

  const salida = {};
  for (const [key, info] of Object.entries(doc.fields ?? {})) {
    const valor =
      info.valueString ??
      info.valueNumber ??
      info.valueDate   ??
      info.valueTime;

    if (valor !== undefined && valor !== null) {
      const claveNueva = RENOMBRE[key] ?? key; // si no está en el mapa, deja el original
      salida[claveNueva] = valor;
    }
  }
  return salida;
}



const modificarURL = (url) => {
    try {
        console.log("url....." ,url)
        let urlObj = new URL(url);
        return `http://127.0.0.1:${process.env.PORT}${urlObj.pathname}`;
    } catch (error) {
        return url; // Si la URL es inválida, la deja sin cambios
    }
};



module.exports = {     
  validacionStart, 
  validacionDNI, 
  validacionRostros, 
  validacionEnd
};

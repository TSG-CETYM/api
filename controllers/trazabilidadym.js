const { armaReturn } = require("../helpers/funciones");
const { getColeccionKey } = require('../dataBase/coleccion');

const stringSimilarity = require('string-similarity');

const fetch = require("node-fetch"); // asegúrate de tenerlo instalado con npm install node-fetch


const {BASE_URL,USERNAME,PASSWORD } = require(`./trazabilidadym_${global.entornoSistema.entorno}.json`);


//const BASE_URL = "https://trazabilidadym-test.atmisiones.gob.ar/api";
//const USERNAME = "saracris_s";
//const PASSWORD = "1234";

const TIPOS = {
  ARCA: "arca",
  RENTAS: "rentax",
}

let tokenATM = {
  token: null,
  expiresAt: 0
};

const CAMPOS = {
  idSituacionIva: {
    campo: "idSituacionIva",
    coleccion: "tipoIvaPersona",
  },
  idProvincia: {
    campo: "idProvincia",
    coleccion: "provincia",
  },
  idLocalidad: {
    campo: "idLocalidad",
    coleccion: "localidad",
  },
  idDepartamento: {
    campo: "idDepartamento",
    coleccion: "departamento",
  },
  idPais: {
    campo: "idPais",
    coleccion: "pais",
  }
}

const KEYS_A_OBTENER = [CAMPOS.idSituacionIva, CAMPOS.idProvincia, CAMPOS.idLocalidad, CAMPOS.idDepartamento, CAMPOS.idPais]

const COLECCION_ACTIVIDADES_ATM = "actividadATM" 




const verficaErroresCertificado = (errorAPI) => {
  try{
    if (errorAPI?.errors && Array.isArray(errorAPI.errors)) {
        const threshold = 0.55;
        // Agrupación
        const grupos = agruparErrores(errorAPI.errors, threshold);
        // Resumen automático
        const resumenes = grupos.map(grupo => generarResumenDinamico(grupo));
        // Reemplazo por los errores agrupados
        errorAPI.errors = grupos.map(grupo => grupo[0]);
    }
    return errorAPI;
  }catch (err) {
    console.log("***********************************************************")
    console.log("Error al verificar errores: ", err);
    return errorAPI
  }
}

function agruparErrores(errors, threshold) {
  const grupos = [];
  const usados = new Set();

  errors.forEach((error, i) => {
      if (usados.has(i)) return;
      const grupo = [error];
      usados.add(i);

      errors.forEach((otroError, j) => {
          if (i !== j && !usados.has(j)) {
              const sim = stringSimilarity.compareTwoStrings(error, otroError);
              if (sim >= threshold) {
                  grupo.push(otroError);
                  usados.add(j);
              }
          }
      });

      grupos.push(grupo);
  });

  return grupos;
}

function generarResumenDinamico(grupo) {
  if (grupo.length === 1) return grupo[0];
  //recorre los grupos y agrega solo la posicion 0 al resumen
  const resumen = grupo.map(texto => texto.split(' ')[0]);  
  // const palabras = grupo.map(texto => texto.split(' '));
  // const resumen = [];

  // for (let i = 0; i < palabras[0].length; i++) {
  //     const palabraActual = palabras[0][i];
  //     if (palabras.every(oracion => oracion[i] === palabraActual)) {
  //         resumen.push(palabraActual);
  //     //} else {
  //     //    resumen.push("...");
  //     //    break; // corta en la primera diferencia
  //     }
  // }

  return resumen.join(' ');
}

// Este objeto contiene las palabras claves de errores, cuando se encuentra
// una de estas palabras claves, se reemplaza por el mensaje correspondiente
// en el objeto
const palabrasClavesDeErroresAReemplazar = {
  'soap': 'Ocurrio un error en la comunicacion con el servicio. Por favor, intente nuevamente mas tarde.'
}



// Funcion para validar errores, se encarga de cambiar el nombre y/o embellecer su formato
const validadorDeErrores = (dataResponse, endpoint = '') => {
  try {
    // Primero analizamos si es un endpoint de creacion de certificados, si es el caso
    // Llamamos a la rutina de Luis para agrupar los errores de forma dinamica
    if (endpoint == "/certificadoa") return verficaErroresCertificado(dataResponse)

    // De lo contrario, analizamos el mensaje de error por si contiene un mensaje de error poco amigable
    if (dataResponse && dataResponse.errors && typeof dataResponse.errors == 'string') {
      for (const key in palabrasClavesDeErroresAReemplazar) {
        if (dataResponse.errors.toLowerCase().includes(key)) {
          // Si el error contiene la palabra clave, lo reemplazamos por el mensaje correspondiente
          dataResponse.errors = palabrasClavesDeErroresAReemplazar[key]
          break; // Salimos del bucle una vez que encontramos la palabra clave
        }
      }
    }
    return dataResponse
  } catch (error) {
    console.log('Ocurrio un error al validar errores: ', error);
    return dataResponse
  }
}


const buscaCamposRelacionados = async (data, urlMongo) => {
  const dataToSend = { ...data }
  try {
    let idDepartamento = "" // idDepartamento a obtener
    let idPais = "" // idPais a obtener

    // Recorremos los campos a obtener
    for (const item in KEYS_A_OBTENER) {
      
      const campoACargar = KEYS_A_OBTENER[item].campo // Obtenemos el campo a cargar
      let consulta = {} // Consulta a realizar en mongo
      let coleccion = KEYS_A_OBTENER[item].coleccion // Obtenemos la coleccion a consultar

      // Preparamos la consulta a realizar y carga los campos _dynamicValue
      switch (campoACargar) {
        case CAMPOS.idSituacionIva.campo:
          const codigoAfip = data.situacionIva.split("-")[0]
          consulta = {
            'data.codigoAfip': {
              $regex: codigoAfip,   // sin ^ ni $ → permite algo antes y después
              $options: "i"      // insensible a mayúsculas/minúsculas
            }
          }
          dataToSend.idSituacionIva = ''
          //dataToSend.idSituacionIva_dynamicValue = data.situacionIva
          if (codigoAfip.length == 0) continue
          break;
        case CAMPOS.idDepartamento.campo:
          consulta = {
            "_id": idDepartamento
          }
          dataToSend.domicilio.idDepartamento = idDepartamento
          //dataToSend.domicilio.idDepartamento_dynamicValue = ''
          continue
          break;
        case CAMPOS.idProvincia.campo:
          consulta = {
            'data.descripcionProvincia': {
              $regex: data.domicilio.provincia,   // sin ^ ni $ → permite algo antes y después
              $options: "i"      // insensible a mayúsculas/minúsculas
            }
          }
          dataToSend.domicilio.idProvincia = ''
          //dataToSend.domicilio.idProvincia_dynamicValue = data.domicilio.provincia
          if (data.domicilio.provincia.length == 0) continue
          break;
        case CAMPOS.idLocalidad.campo:
          consulta = {
            'data.descripcionLocalidad': {
              $regex: data.domicilio.localidad,   // sin ^ ni $ → permite algo antes y después
              $options: "i"      // insensible a mayúsculas/minúsculas
            }
          }
          dataToSend.domicilio.idLocalidad = ''
          //dataToSend.domicilio.idLocalidad_dynamicValue = data.domicilio.localidad
          if (data.domicilio.localidad.length == 0) continue
          break;
        case CAMPOS.idPais.campo:
          consulta = {
            "_id": idPais
          }
          dataToSend.domicilio.idPais = idPais
          //dataToSend.domicilio.idPais_dynamicValue = ''
          continue
          //if (idPais.length == 0) continue
          break;
        default:
          continue
          break;
      }


      console.log('consulta mongo: ', consulta);
      
      // Hace la consulta a mongo
      let rtaGet = await getColeccionKey(JSON.stringify(consulta), coleccion, null, null, null, null, null, null, urlMongo);
      // Si no se encuentra pasamos al siguiente campo
      if ((rtaGet && rtaGet.length == 0) || (rtaGet && typeof rtaGet[0] == 'string' && rtaGet[0] == 'error')) continue

      const resultado = rtaGet[0] // Obtiene el resultado de la consulta

      // Carga los datos necesarios para cada campo en dataToSend
      switch (campoACargar) {
        case CAMPOS.idSituacionIva.campo:
          dataToSend.idSituacionIva = resultado._id // carga el id en el campo correspondiente
          break;
        case CAMPOS.idDepartamento.campo:
        case CAMPOS.idProvincia.campo:
        case CAMPOS.idLocalidad.campo:
        case CAMPOS.idPais.campo:
          dataToSend.domicilio[campoACargar] = resultado._id // Cargae el id en el campo correspondiente
          if (campoACargar == CAMPOS.idProvincia.campo) idPais = resultado.data.idPais // Si es provincia guarda el idPais
          if (campoACargar == CAMPOS.idLocalidad.campo) idDepartamento = resultado.data.idDepartamento // Si es localidad guarda el idDepartamento
          // Cuando estemos en el campo idDepartamento o idPais cargamos el _dynamicValue
          //if (campoACargar == CAMPOS.idDepartamento.campo) dataToSend.domicilio[`${campoACargar}_dynamicValue`] = resultado.data.descripcionDepartamento
          //if (campoACargar == CAMPOS.idPais.campo) dataToSend.domicilio[`${campoACargar}_dynamicValue`] = resultado.data.descripcion
          break;
        default:
          break;
      }
    }
    return dataToSend
  } catch (error) {
    console.log("error en catch de buscaCamposRelacionados: ", error);
    return dataToSend
  }

}

// Valida los codigos de actividades
const validaCodigosActividades = async (data, urlMongo) => {
  const dataToSend = { ...data }
  try {
    // Si no hay actividades no se hace nada
    if (data.actividades.length == 0) return dataToSend

    const codigosActividades = data.actividades.map(item => `${item.codActividad}`) // Obtenemos los codigos de actividades
    
    // Buscamos en mongo las actividades por el codigo
    const consulta = {
      'data.codigoAtm': {
        $in: codigosActividades
      }
    }
    
    // Hace la consulta a mongo
    let rtaGet = await getColeccionKey(JSON.stringify(consulta), COLECCION_ACTIVIDADES_ATM, null, 999, null, null, null, null, urlMongo);    
    
    // Si ocurre un error se devuelve el dataToSend
    if ((rtaGet && typeof rtaGet[0] == 'string' && rtaGet[0] == 'error')) return dataToSend

    // Si es 0 se devuelve el array vacio en actividades
    if (rtaGet.length == 0) {
      dataToSend.actividades = [] // Si no se encuentra ninguna actividad, se vacia el array
      return dataToSend
    }
    
    // Eliminamos el ultimo elemento del array ya que es el total
    rtaGet.pop()
    
    
    if (rtaGet.length == data.actividades.length) return dataToSend // Si son iguales no hay que hacer nada
    
    
    

    // De lo contrario debemos eliminar todas las actividades que no se encuentran en mongo

    const actividadesMongo = rtaGet.map(item => item.data.codigoAtm) // Obtenemos los codigos de actividades de mongo

    // creamos el set de actividades para eliminar duplicados
    const setActividadesMongo = Array.from(new Set(actividadesMongo))
    
    const actFiltradas = setActividadesMongo.map(item => {
      return data.actividades.find(i => `${i.codActividad}` == `${item}`)
    })
    

    // actualizamos el array de actividades
    dataToSend.actividades = actFiltradas

    return dataToSend
    
  } catch (error) {
    console.log(error);
    
    return dataToSend
  }
}


// Función para iniciar sesión y obtener el token
const loginTrazabilidadym = async (retries = 3, delayMs = 200) => {
  const options = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json"
    },
    body: JSON.stringify({ username: USERNAME, password: PASSWORD }),
  };

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      console.log(`Intento ${attempt}: Iniciando loginTrazabilidadym`);

      const response = await fetch(`${BASE_URL}/login`, options);
      const data = await response.json();

      if (!response.ok) {
        throw data; // lanza para que entre al catch
      }

      return data;

    } catch (error) {
      if (attempt === retries) {
        // si es el último intento, lanzar el error final
        return {
          status: "error",
          message: error?.message || "Fallo desconocido",
          errors: "Ocurrió un error al iniciar la comunicación con el servicio de ATM, por favor intente nuevamente más tarde.",
        };
      }

      // espera antes del próximo intento
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
};

const getToken = async () => {
  if (!tokenATM.token || Date.now() >= tokenATM.expiresAt) {
    const rta = await loginTrazabilidadym();
    if (rta.status !== "success" || !rta.data) throw rta;
    tokenATM.token = rta.data;
    tokenATM.expiresAt = Date.now() + 5 * 60 * 1000; // 5 minutos
  }
  return tokenATM.token;
};

const fetchAPI = async (method, endpoint, body = null, retries = 3, delayMs = 200) => {
  const token = await getToken();

  const options = {
    method,
    headers: {
      "Accept": "application/json",
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json"
    }
  };

  if (body) {
    options.body = JSON.stringify(body);
  }

  // intenta la solicitud hasta `retries` veces
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const response = await fetch(`${BASE_URL}${endpoint}`, options);
      const data = await response.json();

      if (!response.ok) {
        throw data; // lanza error para que lo capture el `catch`
      }

      // Si todo sale bien, devuelve la respuesta
      return data; 

    } catch (error) {
      // último intento fallido, hacer throw
      if (attempt === retries) {
        throw error;
      }

      // Si ocurre un error, espera y vuelve a intentar
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
};

const DEMO_CUIT = '20223334440'
// 🔍 Buscar contribuyente
const contribuyenteTrazabilidadym = async (req, res) => {
  try {
    let { tipo, cuit } = req.body;
    const isDemoCuit = cuit == DEMO_CUIT
    if (isDemoCuit) cuit = '30709221201'
    const data = await fetchAPI("GET", `/contribuyente/${tipo}/${cuit}`);
    let rtaToSend = data.data
    if (req.body.tipo == TIPOS.ARCA && data.data && !data.data.errors) {
      // Si es Arca se busca los campos con relaciones
      rtaToSend = await buscaCamposRelacionados(data.data, req.body.sesionToken.urlMongo)
    }
    if (req.body.tipo == TIPOS.RENTAS && data.data && !data.data.errors) {
      // Si es Arca se busca los campos con relaciones
      rtaToSend = await validaCodigosActividades(data.data, req.body.sesionToken.urlMongo)
    }
    if (isDemoCuit && rtaToSend && rtaToSend.cuit) {
        rtaToSend.cuit = DEMO_CUIT
        rtaToSend.razonSocial = 'Secadero CeTYM Test SRL'
    }

    res.status(200).json(await armaReturn(200, "ok", rtaToSend));
  } catch (error) {
    res.status(500).json(await armaReturn(500, "error", validadorDeErrores(error)));
  }
};

// ✉️ Actualizar email
const contribuyenteActMail = async (req, res) => {
  try {
    const { cuit, email } = req.body;
    if (!cuit || !email) {
      return res.status(400).json(await armaReturn(400, "Error: CUIT y Email son requeridos", ""));
    }

    const data = await fetchAPI("PUT", `/contribuyente/${cuit}`, { email });
    res.status(200).json(await armaReturn(200, "ok", data));
  } catch (error) {
    res.status(500).json(await armaReturn(500, "error", validadorDeErrores(error)));
  }
};



// ➕ Crear contribuyente
const contribuyenteNuevo = async (datos) => {
  const camposObligatorios = [
    "cuit", "denominacion", "tipoDocumento", "numeroDocumento",
    "tipoDomicilio", "codProvincia", "codDepartamento", "codLocalidad",
    "codPostal", "domCalle", "domNumero", "email", "telefono"
  ];
  
  const faltantes = camposObligatorios.filter(c => datos[c] == undefined);
  if (faltantes.length > 0) {
    return {
      ok: false,
      msj: `Error faltan campos para realizar la accion: ${faltantes.join(", ")}`,
    }
  }

  if (!/^\d{11}$/.test(datos.cuit)) {
    return {
      ok: false,
      msj: `Error CUIT inválido.`,
    }
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.email)) {
    return {
      ok: false,
      msj: `Error Email inválido`,
    }
  }

  if (!/^\d{10,15}$/.test(datos.telefono.toString())) {
    return {
      ok: false,
      msj: `Error Teléfono inválido`,
    }
  }

  try {
    const rta = await fetchAPI("POST", `/contribuyente`, datos);
    return {
      ok: true,
      data: rta,
    }
  } catch (error) {
    return {
      ok: false,
      error: validadorDeErrores(error)
    }
  }
};


function parseSafeInt(value) {
  const parsed = parseInt(value, 10);
  return Number.isNaN(parsed) ? 0 : parsed;
}


// 🧾 Crear certificado
const contribuyenteCertificado = async (datos) => {
  const camposObligatorios = [
    "cuit", "codDelegacion", "delegado", "actividades"
  ];

  const faltantes = camposObligatorios.filter(c => !datos[c] && datos[c] !== 0);
  if (faltantes.length > 0) {
    return {
      ok: false,
      msj: `Error faltan campos para realizar la accion: ${faltantes.join(", ")}`,
    }
  }

  if (datos.actividades.length == 0) {
    return {
      ok: false,
      msj: `Error faltan actividades`,
    }
  }

  if (!/^\d{11}$/.test(datos.cuit.toString())) {
    return {
      ok: false,
      msj: `Error CUIT inválido`,
    }
  }

  //TODO validar esto, si debemos mandar o no el 0: codActividad: item.codActividad.length == 5 ? `0${item.codActividad}` : item.codActividad
  //codActividad: item.codActividad.length == 5 ? `0${item.codActividad}` : item.codActividad,
  //inscripcion: `${datos.cuit}`,
  
  // Parsea los campos a enteros para evitar errores en la api
  datos.actividades = datos.actividades.map(item => {
    return {
      ...item,
      numPartida:parseSafeInt(item.numPartida),
      hectareas: parseSafeInt(item.hectareas),
      lote: parseSafeInt(item.lote),
      codMunicipio: parseSafeInt(item.codMunicipio),
      codPostal: parseSafeInt(item.codPostal),
      numero: parseSafeInt(item.numero),
    }
  })
  console.log('datos a enviar: ', JSON.stringify(datos));
  
  try {
    const rta = await fetchAPI("POST", `/certificadoa`, datos);
    return {
      ok: true,
      data: rta,
    }
  } catch (error) {
    console.log("error en contribuyenteCertificado: ", JSON.stringify(error));
    
    return {
      ok: false,
      error: validadorDeErrores(error, "/certificadoa")
    }
  }
};


// Agrega nueva actividad a contribuyente
const agregaActividadContribuyente = async (datos) => {
  const { cuit, actividades } = datos

  if (!cuit || !actividades) {
    return {
      ok: false,
      msj: `Error faltan campos para realizar la accion: CUIT y actividades`,
    }
  }

  // Verificamos que cada actividad tenga los campos: inscripcion, codActividad, fechaVigencia
  const camposObligatorios = [
    "inscripcion", "codActividad", "codArticulo", "fechaVigenciaDesde"
  ];
  const faltantes = actividades.filter(item => {
    return camposObligatorios.some(c => item[c] == undefined)
  });
  if (faltantes.length > 0) {
    return {
      ok: false,
      msj: `Error faltan campos en actividades para realizar la accion: ${faltantes.join(", ")}`,
    }
  }
  

  try {
    const rta = await fetchAPI("POST", `/actividades`, datos);
    return {
      ok: true,
      data: rta,
    }
  } catch (error) {
    return {
      ok: false,
      error: validadorDeErrores(error)
    }
  }
};

module.exports = {
  contribuyenteTrazabilidadym,
  contribuyenteActMail,
  contribuyenteCertificado,
  fetchAPI,
  contribuyenteNuevo,
  agregaActividadContribuyente
};

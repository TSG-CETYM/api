const { request } = require("express");
const { getColeccionBase } = require("../dataBase/coleccionBase.js");
const { getSeguirdadColeccion } = require("../dataBase/coleccionSeguridad.js");
const { getColeccion } = require("../dataBase/coleccion.js");
const { armaReturn } = require("../helpers/funciones");
const _ = require('lodash');


async function covierteObejtoString(obj, parentKey = '') {
  try {
    let result = {};

    for (let key in obj) {
      if (typeof obj[key] === 'object' && !(obj[key] instanceof Date) && obj[key] !== null) {
        if (Array.isArray(obj[key])) {
          // Si el valor es un array, iteramos sobre sus elementos
          for (let i = 0; i < obj[key].length; i++) {
            const arrayKey = parentKey + key + '[index]' + i;
            if (typeof obj[key][i] === 'object' && !(obj[key][i] instanceof Date) && obj[key][i] !== null) {
              // Si el elemento del array es un objeto, llamamos a la función recursivamente
              const nested = await covierteObejtoString(obj[key][i], arrayKey + '.');
              result = { ...result, ...nested };
            } else {
              // Si el elemento del array no es un objeto, lo agregamos al resultado
              result[arrayKey] = obj[key][i];
            }
          }
        } else {
          // Si el valor es un objeto (pero no un array), llamamos a la función recursivamente
          const nested = await covierteObejtoString(obj[key], parentKey + key + '.');
          result = { ...result, ...nested };
        }
      } else {
        // Si el valor no es un objeto ni un array, lo agregamos al resultado con la clave combinada
        result[parentKey + key] = obj[key];
      }
    }

    return result;

  } catch (error) {
    return null;
  }
}


async function getSeguirdad(coleccionUsuario, id, coleccion, urlMongo, idAppCliente, criterio) {
  try {
    // busca la seguridad de la coleccion para el usuario
    let seguridad = await getSeguirdadColeccion(coleccionUsuario, id, coleccion, 'personal', urlMongo, idAppCliente)
    if (!seguridad || !seguridad.length > 0 || !seguridad[0].data || !seguridad[0].data[criterio]) {
      // si no tiene como personal buscar en el usuario si tiene grupo, obtener el id y empezar a validar
      const usuario = await getColeccion(coleccionUsuario, id, urlMongo)
      if (usuario && usuario.length > 0 && usuario[0].data && usuario[0].data.idGrupo) {
        seguridad = await getSeguirdadColeccion(
          coleccionUsuario,
          usuario[0].data.idGrupo,
          coleccion,
          'grupo',
          urlMongo,
          idAppCliente
        );
      }
      if (!seguridad || !seguridad.length > 0 || !seguridad[0].data || !seguridad[0].data[criterio]) {
        seguridad = await getSeguirdadColeccion(
          coleccionUsuario,
          "#TODOS#",
          coleccion,
          'grupo',
          urlMongo,
          idAppCliente
        );
      }
    }
    return seguridad
  } catch (error) {
    return null
  }
}


async function analizaSeguridad(body, condiciones, creaConsulta = true) {
  try {
    let respuesta = { error: false, msj: "ok", data: null };
    let error = false;
    let propiedadesEncontradas = [];

    async function buscarPropiedad(objeto, propiedadesKeys, propiedadesValue, recorrido = {}, isArray = false) {
      try {
        // si hay un error en la busqueda retorna null
        if (error) {
          return null;
        }
        // Itera sobre todas las propiedades del objeto de la consulta
        for (const key in objeto) {
          let keyABuscar = key
          //remplaza por si es un array de objetos, esto se usa en el metodo write o PUT, por si se quiere modificar o crear un array de objetos
          if (key.includes("[index]")) {
            keyABuscar = key.replace(/\[index\]\d*/g, function (match) {
              return "[index]";
            });
          }
          const indexPropiedad = propiedadesKeys.indexOf(keyABuscar);
          // pregunta si el key no esta en las condiciones de seguridad y si es un array de objetos
          if (typeof objeto[key] === "object" && !(objeto[key] instanceof Date) && indexPropiedad === -1) {
            // entra en recursividad y sigue buscando en la consulta si es un objeto o un array
            if (Array.isArray(objeto[key])) {
              let valor = await buscarPropiedad(objeto[key], propiedadesKeys, propiedadesValue, [], true);
              if (error) {
                return null;
              }
              // si crea consulta agrega el valor al recorrido
              if (creaConsulta) {
                if (valor.length > 0) {
                  recorrido[key] = valor;
                }
              }
            } else {
              let valor = await buscarPropiedad(objeto[key], propiedadesKeys, propiedadesValue, recorrido.key, false);
              if (error) {
                return null;
              }
              // si crea consulta agrega el valor al recorrido
              if (creaConsulta) {
                if (Object.keys(valor).length > 0) {
                  recorrido[key] = valor;
                }
              }
            }
          } else if (indexPropiedad !== -1) {
            // si el key esta en las condiciones de seguridad pregunta si el valor es diferente al valor de la consulta
            if (JSON.stringify(propiedadesValue[indexPropiedad]) != JSON.stringify(objeto[key])) {
              // si el valor no esta en el array de valores o no es un array no tiene permiso
              if ((Array.isArray(propiedadesValue[indexPropiedad]) && !propiedadesValue[indexPropiedad].includes(objeto[key])) || !Array.isArray(propiedadesValue[indexPropiedad])) {
                respuesta = { error: true, msj: `No tiene permiso para acceder a la propiedad ${key} con el valor ${objeto[key]}`, data: null, };
                error = true;
                return null;
              } else {
                //  si propiedadesValue[indexPropiedad] es un array y objeto[key] está presente dentro de ese array
                // de lo contrario agrega el valor al recorrido
                if (creaConsulta) {
                  if (isArray) {
                    recorrido.push(objeto[key]);
                  } else {
                    recorrido[key] = objeto[key];
                  }
                  propiedadesEncontradas.push(keyABuscar); // agrega la propiedad al array de propiedades encontradas
                }
              }
            } else {
              // si el valor de la condicion es igual al valor de la consulta lo agrega al recorrido
              if (creaConsulta) {
                // si el valor de la condicion es igual al valor de la consulta
                if (isArray) {
                  recorrido.push(objeto[key]);
                } else {
                  recorrido[key] = objeto[key];
                }
                propiedadesEncontradas.push(keyABuscar);
              }
            }
          } else {
            // si es un key que no esta en las condiciones de seguridad lo carga normalmente
            if (creaConsulta) {
              if (isArray) {
                recorrido.push(objeto[key]);
              } else {
                recorrido[key] = objeto[key];
              }
            }
          }
        }
        respuesta = { error: false, msj: "ok", data: recorrido };
        return recorrido;
      } catch (error) {
        respuesta = {
          error: true,
          msj: `Error interno al validar seguridad`,
          data: null,
        };
        return null;
      }
    }


    // combina todas las condiciones de seguridad en un unico objeto
    const combinedObject = condiciones.reduce((accumulator, currentObject) => {
      return { ...accumulator, ...currentObject };
    }, {});

    // obtiene los keys de las condiciones de seguridad y los values
    const condicionesKeys = Object.keys(combinedObject);
    const condicionesValues = Object.values(combinedObject);

    // verifica que todas las propiedades de la consulta esten en los permisos
    let recorridos = await buscarPropiedad(
      body,
      condicionesKeys,
      condicionesValues,
      {},
      false
    );
    if (error || !creaConsulta) {
      return respuesta;
    }

  
    // si creaConsulta es true y no tuvo errores, analiza si falta una condicion y la carga a la consulta
    let consulta = { $and: [recorridos] }; // consulta base
    let or = [];
    for (let i = 0; i < condiciones.length; i++) {
      let and = [];
      const condicion = condiciones[i]; // condicion de seguridad
      const keys = Object.keys(condicion); // keys de la condicion
      for (let j = 0; j < keys.length; j++) { // recorre las keys de la condicion
        const element = keys[j];  // key de la condicion
        // Esta condicion se quito Porque si o si debe estar igualada la propiedad
        //if (!propiedadesEncontradas.includes(element)) { // si la propiedad no esta en las propiedades encontradas la agrega a la consulta
          if (Array.isArray(condicion[element])) { // si el valor de la condicion es un array lo agrega con el $in
            and.push({ [element]: { $in: [...condicion[element]] } });
          } else { // si no es un array lo agrega normalmente
            and.push({ [element]: condicion[element] });
          }
        //}
      }
      // si tiene propiedades las agrega al and
      if (and.length > 0) or.push({ $and: [...and] });

      //or.push({ $and: [...and] }); // agrega todas las propiedades dentro del and
    }

    // Agrega todas las propiedades dentro del or
    if (or.length > 0) consulta['$and'].push({ $or: [...or] });

    return { error: false, msj: "ok", data: consulta };
  } catch (error) {
    console.log(error);
    return {
      error: true,
      msj: "Error interno al verificar seguridad",
      data: null,
    };
  }
}

const analizaSeguridadProject = async ({ coleccionPrincipal, projectPrincipal, concatenar = [], asColeccionesConcatenadas, projectsPorColeccion }) => {
  try {
    // Itera los projects por coleccion
    let nuevoProjectPrincipal = { ...projectPrincipal };
    let nuevoConcatenar = [...concatenar];
    const asColecciones = Object.values(asColeccionesConcatenadas).filter((as) => as != coleccionPrincipal);

    // Itera los projects por coleccion
    for (const coleccionProject in projectsPorColeccion) {
      const projectsPermitidos = projectsPorColeccion[coleccionProject] ?? {};
      
      // Carga el project a analizar
      let projectAAnalizar = {...projectPrincipal}
      // Si no es la coleccion principal busca el project a analizar del concatenar
      if (coleccionProject != coleccionPrincipal) {
        projectAAnalizar = _.find(concatenar, { from: coleccionProject })?.project ?? {};
      }
      
      // Si es la coleccion principal agrega los as a los projects permitidos 
      if (coleccionProject == coleccionPrincipal && projectsPermitidos.length > 0) {
        projectsPermitidos.push(...asColecciones.map((as) => `data.${as}`))
      }

      const keysProject = Object.keys(projectAAnalizar);
      

      // Itera los projects de la coleccion
      for (let i = 0; i < keysProject.length; i++) {
        const key = keysProject[i];
        // Si el key no esta en los projects permitidos lo elimina
        if (!projectsPermitidos.includes(key)) {
          delete projectAAnalizar[key];
        }
      }

      if (keysProject.length == 0 || (keysProject.length > 0 && Object.keys(projectAAnalizar).length == 0)) {
        // Agrega los projects permitidos a la coleccion [project] : 1

        projectAAnalizar = projectsPermitidos.reduce((acc, curr) => {
          if ( asColecciones.includes(`${curr.split(".")[1] ?? ''}`)  && curr != coleccionPrincipal) {
            acc[curr] = `$${curr}`;
          }else{
            acc[curr] = 1;
          }
          return acc;
        }, {});
      }

      if (coleccionProject == coleccionPrincipal) {
        nuevoProjectPrincipal = {...projectAAnalizar};
      }else{
        // Si no es la coleccion principal agrega el project a concatenar
        const indexConcatenar = _.findIndex(nuevoConcatenar, { from: coleccionProject });
        if (indexConcatenar >= 0) {
          nuevoConcatenar[indexConcatenar].project = projectAAnalizar;
        }
      }
    }
    
    return { error: false, msj: "ok", data: {nuevoProjectPrincipal, nuevoConcatenar} };

  } catch (error) {
    console.log(error);
    
    return {
      error: true,
      msj: "Error interno al verificar seguridad project",
      data: null,
    };
  }
}


/**
 * Obtiene las colecciones usadas en la consulta sus as y los filtros por coleccion
 * @param {Array} operacion - Operaciones de la consulta
 * @param {String} coleccionBase - Coleccion base de la consulta
 * @param {Boolean} isGetKey - Indica si la consulta es un getKey 
 * @returns {Object} - Objeto con las colecciones usadas, los as de las mismas y los filtros por coleccion
 */
const obtieneColeccionesUsadasYFiltros = async (operacion, coleccionBase, isGetKey) => {
  let coleccionesUsadas = [coleccionBase]  // Array para almacenar las colecciones usadas
  let asColeccionesConcatenadas = { [coleccionBase]: coleccionBase }; // Objeto para almacenar las colecciones concatenadas con su as
  let filtrosPorColeccion = { [coleccionBase]: [] }; // Objeto para almacenar los filtros por coleccion

  // Obtiene todas las colecciones usadas en la consulta
  try {
    // itera sobre las operacion
    for (let i = 0; i < operacion.length; i++) {
      const consulta = operacion[i];
      const { concatenar, ...restoConsulta } = consulta;

      // Si es un get key se agrega la consulta a filtros por coleccion
      if (isGetKey) filtrosPorColeccion[coleccionBase] = [restoConsulta]

      // Itera sobre los keys de la consulta
      for (const key in consulta) {
        // si el key es concatenar agrega las colecciones usadas y sus as
        if (key == "concatenar") {
          let arrayConcatenar = consulta[key];
          // si no es un array lo convierte en un array para despues iterarlo
          if (!Array.isArray(arrayConcatenar)) arrayConcatenar = [arrayConcatenar];
          for (let i = 0; i < arrayConcatenar.length; i++) {
            const concatenacion = arrayConcatenar[i];
            coleccionesUsadas.push(concatenacion.from);
            asColeccionesConcatenadas[concatenacion.from] = concatenacion.as;
          }
          // si es un getKey solo agrega la consulta a filtros por coleccion ya que no tiene 'filtros'
          if (isGetKey) {
            // carga la consulta a filtros por coleccion
            coleccionesUsadas.map((coleccion) => {
              filtrosPorColeccion[coleccion] = [restoConsulta];
            })
          }
        }
        // Si no es un getKey y el key es filtros agrega los filtros por coleccion
        if (!isGetKey && key == "filtros") {
          const filtros = consulta[key];
          // Agrega los filtros por coleccion
          coleccionesUsadas.map((coleccion) => {
            if (!filtrosPorColeccion[coleccion]) filtrosPorColeccion[coleccion] = []
            filtrosPorColeccion[coleccion].push(filtros);
          })
        }
      }
    }
    // Si la consulta no tiene filtros en la coleccion base y no es un getKey, carga un filtro vacio, para despues poder concatenar los criterios
    if (filtrosPorColeccion[coleccionBase].length <= 0 && !isGetKey) filtrosPorColeccion[coleccionBase].push({});

    return { coleccionesUsadas, asColeccionesConcatenadas, filtrosPorColeccion };
  } catch (error) {
    console.log("error: ", error);
    return null
  }
}



async function methodRead(req, res, next) {
  try {
    const isGetKey = req.path == "/getKey" // Indica si la consulta es un getKey

    const { coleccion, consulta, concatenar, operaciones = [], project = {} } = req.body;
    const consultas = [...operaciones] // Array para almacenar las consultas
    let objetoConsulta = JSON.parse(consulta ?? "{}"); // Parsea la consulta si es un getKey

    // Si es un get key se agrega la consulta a consultas con su concatenar si es que lo tiene
    if (isGetKey) {
      consultas.push({ ...objetoConsulta })
      if (concatenar) {
        let arrayConcatenar = JSON.parse(concatenar);
        if (!Array.isArray(arrayConcatenar)) arrayConcatenar = [arrayConcatenar];
        consultas[0].concatenar = arrayConcatenar;
      }
    }

    // consultas[0].concatenar

    // Obtiene las colecciones usadas en la consulta, los as de las mismas y los filtros usados por cada coleccion
    const filtrosYColecciones = await obtieneColeccionesUsadasYFiltros(consultas, coleccion, isGetKey);

    if (!filtrosYColecciones) {
      res.status(400);
      let rtaReturn = await armaReturn(400, "error al obtener colecciones usadas y filtros", "");
      return res.json(rtaReturn);
    }

    const { coleccionesUsadas, asColeccionesConcatenadas, filtrosPorColeccion } = filtrosYColecciones;

    let criterios = {}; // Objeto de criterios por coleccion

    let criteriosConcatenadosPorColeccion = {}; // Objeto para almacenar los criterios concatenados por coleccion

    let projectsPorColeccion = {}; // Objeto para almacenar los projects por coleccion

    // Itera las colecciones usadas en la consulta para obtener los criterios de seguridad
    for (let i = 0; i < coleccionesUsadas.length; i++) {
      const nombreColeccion = coleccionesUsadas[i];
      const isColeccionBase = nombreColeccion == coleccion; // Indica si la coleccion es la coleccion base
      const datosColeccion = await getColeccionBase(req.body.sesionToken.urlMongo, nombreColeccion, "1"); //ver version
      if (datosColeccion && datosColeccion.length > 0 && datosColeccion[0].data && datosColeccion[0].data.seguridad && datosColeccion[0].data.seguridad == "S") {
        // Obtiene la seguridad de la coleccion para el usuario
        let seguridad = await getSeguirdad(req.body.sesionToken.coleccion, req.body.sesionToken._id, nombreColeccion, req.body.sesionToken.urlMongo, req.body.sesionToken.idAppCliente, 'criteriosRead')
        // Si tiene seguridad y criteriosRead los carga en criterios
      
        if (seguridad && seguridad.length > 0 && seguridad[0].data && seguridad[0].data.criteriosRead) {
          let criteriosRespuesta = []; // array para cargar todos los criterios
          for (let j = 0; j < seguridad[0].data.criteriosRead.length; j++) {
            // Si el criterio está en estado activo
            if (seguridad[0].data.criteriosRead[j].estado == "A") {
              seguridad[0].data.criteriosRead[j].data = JSON.parse(seguridad[0].data.criteriosRead[j].data)
              let iteracionCriterio = seguridad[0].data.criteriosRead[j].data;
              let criteriosIteracion = {}
              for (let key in iteracionCriterio) {
                // busca si tiene alguna key o valor especial  
                switch (iteracionCriterio[key]) {
                  case "#sesionLog._id#":
                    seguridad[0].data.criteriosRead[j].data[key] =
                      req.body.sesionLog._id;
                    break;

                  default:
                    break;
                }

                // Analiza si es la coleccion base, si no lo es busca el as y crea el criterio en base a eso
                if (!isColeccionBase) {
                  const asColeccion = asColeccionesConcatenadas[nombreColeccion];
                  criteriosIteracion[`${asColeccion}.${key}`] = seguridad[0].data.criteriosRead[j].data[key];
                } else {
                  criteriosIteracion[key] = seguridad[0].data.criteriosRead[j].data[key]
                }
              }
              criteriosRespuesta.push(criteriosIteracion);
            }

          }
          // Carga los projects de la coleccion
          if (seguridad[0].data.criteriosReadProject && seguridad[0].data.criteriosReadProject.length > 0) {
            projectsPorColeccion[nombreColeccion] = seguridad[0].data.criteriosReadProject;
          }

          // Carga los criterios en el objeto de criterios
          criterios[nombreColeccion] = criteriosRespuesta;
        } else {
          return res.status(400).json({
            inStatus: 105,
            msgStatus:
              "no tiene permiso para acceder a la coleccion " + nombreColeccion,
            data: [],
          });
        }
      }
    }

    // antes de seguir verifica si tiene criterios de seguridad
    const criteriosColecciones = Object.keys(criterios);

    const {error, data: dataProject, msj} = await analizaSeguridadProject({ coleccionPrincipal: coleccion, projectPrincipal: project, concatenar:consultas[0].concatenar, asColeccionesConcatenadas, projectsPorColeccion })
    if (error) {
      res.status(400);
      let rtaReturn = await armaReturn(
        400,
        msj || "error validando seguridad project",
        ""
      );
      return res.json(rtaReturn);
    }

    const {nuevoProjectPrincipal, nuevoConcatenar} = dataProject
    req.body.project = nuevoProjectPrincipal;
    req.body.concatenar = JSON.stringify(nuevoConcatenar);

    if (criteriosColecciones.length <= 0) {
      return next();
    }

    // Itera las colecciones con criterios
    for (let i = 0; i < criteriosColecciones.length; i++) {
      const nombreColeccion = criteriosColecciones[i];
      const criteriosDeLaColeccion = criterios[nombreColeccion];
      const filtrosDeLaColeccion = filtrosPorColeccion[nombreColeccion];
      let error = false;
      let respuestaConsulta = { error: false, msj: "ok", data: null };

      // analiza si existen filtros para esa coleccion
      if (filtrosDeLaColeccion) {
        error = criteriosDeLaColeccion.length > 0; // Pone el error en true si tiene criterios
        // Itera los criterios de la coleccion
        for (let j = 0; j < criteriosDeLaColeccion.length; j++) {
          const criterio = criteriosDeLaColeccion[j];
          // Itera los filtros de la coleccion
          for (let k = 0; k < filtrosDeLaColeccion.length; k++) {
            const filtro = filtrosDeLaColeccion[k];
            // Analiza la seguridad por criterio
            const analizaSeguridadPorCriterio = await analizaSeguridad(
              filtro,
              [criterio],
              false
            );
            respuestaConsulta = analizaSeguridadPorCriterio
            // Si la consulta sale bien guarda el criterio para concatenar con los otros que coinciden
            if (analizaSeguridadPorCriterio && !analizaSeguridadPorCriterio.error) {
              error = false;
              if (!criteriosConcatenadosPorColeccion[nombreColeccion]) criteriosConcatenadosPorColeccion[nombreColeccion] = []
              criteriosConcatenadosPorColeccion[nombreColeccion].push(criterio);
            }

          }
        }
      } else {
        // si no tiene filtros solo guarda los criterios
        criteriosConcatenadosPorColeccion[nombreColeccion] = criteriosDeLaColeccion;
      }
      // Si no encontro ningun criterio que coincida con los filtros de la coleccion arroja error
      if (error) {
        res.status(400);
        let rtaReturn = await armaReturn(
          400,
          respuestaConsulta.msj || "error validando seguridad",
          ""
        );
        return res.json(rtaReturn);
      }
    }

    // Si llego hasta este punto debemos armar la consulta final con todos los criterios
    let nuevaConsulta = null;
    if (isGetKey) {
      // Si estamos en un getKey debemos obtener todos los criteriosConcatenadosPorColeccion y unirlos para formar un solo array de criterios
      let criteriosConcatenados = [];
      const colecciones = Object.keys(criteriosConcatenadosPorColeccion);
      for (let i = 0; i < colecciones.length; i++) {
        const coleccion = colecciones[i];
        criteriosConcatenados = [...criteriosConcatenados, ...criteriosConcatenadosPorColeccion[coleccion]];
      }
      // Una vez obtenidos todos los criterios concatenados se procede a analizar la seguridad
      nuevaConsulta = await analizaSeguridad(
        objetoConsulta,
        criteriosConcatenados
      );

      // Si sale mal retornamos un error
      if (!nuevaConsulta || nuevaConsulta.error) {
        res.status(400);
        let rtaReturn = await armaReturn(
          400,
          nuevaConsulta.msj || "error validando seguridad",
          ""
        );
        return res.json(rtaReturn);
      }
    } else {
      // Si no es un getKey analiza los criterios concatenados por cada coleccion
      const colecciones = Object.keys(criteriosConcatenadosPorColeccion);
      for (let i = 0; i < colecciones.length; i++) {
        const nombreColeccion = colecciones[i];
        let criteriosConcatenados = criteriosConcatenadosPorColeccion[nombreColeccion];
        nuevaConsulta = await analizaSeguridad(
          {},
          criteriosConcatenados
        );
        if (!nuevaConsulta || nuevaConsulta.error) {
          res.status(400);
          let rtaReturn = await armaReturn(
            400,
            nuevaConsulta.msj || "error validando seguridad",
            ""
          );
          return res.json(rtaReturn);
        }
        // Si no contiene ningun error debo ubicar el nuevo filtro en las consultas seguido de la coleccion concatenada
        let index = operaciones.findIndex((element) => {
          if (element.concatenar) {
            if (!Array.isArray(element.concatenar)) element.concatenar = [element.concatenar];
            for (let i = 0; i < element.concatenar.length; i++) {
              const concatenacion = element.concatenar[i];
              if (concatenacion.from == nombreColeccion) {
                return true;
              }
            }
          }
          return false;
        });
        // Si no encuntra el indice y si la coleccion no es la coleccion base retorna un error
        if (index == -1 && nombreColeccion != coleccion) {
          res.status(400);
          let rtaReturn = await armaReturn(
            400,
            "Error interno en el servidor al buscar la coleccion concatenada",
            ""
          );
          return res.json(rtaReturn);
        }
        // Si la coleccion es la coleccion base agrega el filtro al principio
        if (nombreColeccion == coleccion) {
          // Si es la coleccion base agrega el filtro al principio
          operaciones.unshift({ 'filtros': { ...nuevaConsulta.data } });
        } else {
          // Si no es la coleccion base agrega el filtro justo despues de la concatenacion
          operaciones.splice(index + 1, 0, { 'filtros': { ...nuevaConsulta.data } });
        }

      }
      nuevaConsulta = { error: false, msj: "ok", data: operaciones }
    }

    //  Si ocurrio un error en la consulta retorna un error
    if (!nuevaConsulta) {
      res.status(400);
      let rtaReturn = await armaReturn(400, "error validando seguridad", "");
      return res.json(rtaReturn);
    }

    req.body.consulta = JSON.stringify(nuevaConsulta.data);
    return next();

  } catch (error) {
    console.log("error catch: ", error);
    res.status(500);
    let rtaReturn = await armaReturn(400, error.toString() || "error #catch# validando seguridad", "");
    return res.json(rtaReturn);
  }
}

async function methodRead_ant(req, res, next) {
  try {
    const { coleccion, consulta, concatenar } = req.body;

    let coleccionesUsadas = [coleccion]; // Array para almacenar las colecciones usadas
    let asColeccionesConcatenadas = { [coleccion]: coleccion }; // Objeto para almacenar las colecciones concatenadas con su as
    let criterios = {};

    let criteriosConcatenados = [];
    if (concatenar) {
      let arrayConcatenar = JSON.parse(concatenar);
      if (!Array.isArray(arrayConcatenar))
        arrayConcatenar = [arrayConcatenar];
      for (let i = 0; i < arrayConcatenar.length; i++) {
        const element = arrayConcatenar[i];
        coleccionesUsadas.push(element.from);
        asColeccionesConcatenadas[element.from] = element.as;
      }
    }

    for (let i = 0; i < coleccionesUsadas.length; i++) {
      const element = coleccionesUsadas[i]; //nombre de la coleccion
      const datosColeccion = await getColeccionBase(req.body.sesionToken.urlMongo, element, "1"); //ver version
      if (datosColeccion && datosColeccion.length > 0 && datosColeccion[0].data && datosColeccion[0].data.seguridad && datosColeccion[0].data.seguridad == "S") {
        // busca la seguridad de la coleccion para el usuario
        let seguridad = await getSeguirdad(req.body.sesionToken.coleccion, req.body.sesionToken._id, element, req.body.sesionToken.urlMongo,req.body.sesionToken.idAppCliente, 'criteriosRead')

        if (
          seguridad &&
          seguridad.length > 0 &&
          seguridad[0].data &&
          seguridad[0].data.criteriosRead
        ) {
          let criteriosRespuesta = [];
          for (let j = 0; j < seguridad[0].data.criteriosRead.length; j++) {
            if (seguridad[0].data.criteriosRead[j].estado == "A") {
              seguridad[0].data.criteriosRead[j].data = JSON.parse(seguridad[0].data.criteriosRead[j].data)
              let iteracionCriterio = seguridad[0].data.criteriosRead[j].data;
              let criteriosIteracion = {}
              for (let key in iteracionCriterio) {
                // busca si tiene alguna key o valor especial
                if (Object.hasOwnProperty.call(iteracionCriterio, key)) {

                  switch (iteracionCriterio[key]) {
                    case "#sesionLog._id#":
                      seguridad[0].data.criteriosRead[j].data[key] =
                        req.body.sesionLog._id;
                      break;
                    default:
                      break;
                  }
                  criteriosIteracion[key] = seguridad[0].data.criteriosRead[j].data[key]
                }
              }
              criteriosRespuesta.push(criteriosIteracion);
            }

          }

          criterios[element] = criteriosRespuesta;
        } else {
          return res.status(400).json({
            inStatus: 105,
            msgStatus:
              "no tiene permiso para acceder a la coleccion " + element,
            data: [],
          });
        }
      }
    }

    let objetoConsulta = JSON.parse(consulta);

    // Obtiene todos los criterios de las colecciones concatenadas
    const fromColecciones = Object.keys(asColeccionesConcatenadas);
    for (let i = 0; i < fromColecciones.length; i++) {
      const from = fromColecciones[i]; //nombre de la coleccion
      let as = asColeccionesConcatenadas[from];
      let error = (criterios[from] && criterios[from].length > 0) ? true : false
      // si la coleccion es diferente a la coleccion principal
      if (from != coleccion && criterios[from]) {
        let respuestaConsulta = { error: false, msj: "ok", data: null };
        for (let j = 0; j < criterios[from].length; j++) {
          let nuevoCriterio = {};
          const iteracionCriterio = criterios[from][j];
          for (const key in iteracionCriterio) {
            if (Object.hasOwnProperty.call(iteracionCriterio, key)) {
              const element = iteracionCriterio[key];
              // añade el as usado para la concatenacion
              nuevoCriterio[`${as}.${key}`] = element;
            }
          }
          // tiene todos los criterios
          const consultaAnalizada = await analizaSeguridad(
            objetoConsulta,
            [nuevoCriterio],
            false
          );

          respuestaConsulta = consultaAnalizada;
          // Si la consulta sale bien guarda el criterio para concatenar con los otros que coinciden
          if (consultaAnalizada && !consultaAnalizada.error) {
            error = false //cambia el error para determinar que encontro uno o mas criterios salieron bien
            criteriosConcatenados.push(nuevoCriterio)
          }
        }
        if (error) {
          res.status(400);
          let rtaReturn = await armaReturn(
            400,
            respuestaConsulta.msj || "error validando seguridad",
            ""
          );
          return res.json(rtaReturn);
        }
      } else if (criterios[from]) {
        let respuestaConsulta = { error: false, msj: "ok", data: null };
        for (let j = 0; j < criterios[from].length; j++) {
          let nuevoCriterio = { ...criterios[from][j] };
          const consultaAnalizada = await analizaSeguridad(
            objetoConsulta,
            [nuevoCriterio],
            false
          );
          respuestaConsulta = consultaAnalizada
          // Si la consulta sale bien guarda el criterio para concatenar con los otros que coinciden
          if (consultaAnalizada && !consultaAnalizada.error) {
            error = false //cambia el error para determinar que encontro uno o mas criterios salieron bien
            criteriosConcatenados.push(nuevoCriterio)
          }
        }
        if (error) {
          res.status(400);
          let rtaReturn = await armaReturn(
            400,
            respuestaConsulta.msj || "error validando seguridad",
            ""
          );
          return res.json(rtaReturn);
        }
      }
    }
    if (criteriosConcatenados.length <= 0) {
      return next();
    }

    const nuevaConsulta = await analizaSeguridad(
      objetoConsulta,
      criteriosConcatenados
    );

    if (!nuevaConsulta || nuevaConsulta.error) {
      res.status(400);
      let rtaReturn = await armaReturn(
        400,
        nuevaConsulta.msj || "error validando seguridad",
        ""
      );
      return res.json(rtaReturn);
    }
    req.body.consulta = JSON.stringify(nuevaConsulta.data);
    return next();

  } catch (error) {
    res.status(500);
    let rtaReturn = await armaReturn(400, error.toString() || "error #catch# validando seguridad", "");
    return res.json(rtaReturn);
  }
}


async function methodWrite(req, res, next) {
  try {

    const { coleccion, data } = req.body;
    let criterios = {};
    const datosColeccion = await getColeccionBase(req.body.sesionToken.urlMongo, coleccion, "1"); //ver version
    if (datosColeccion && datosColeccion.length > 0 && datosColeccion[0].data && datosColeccion[0].data.seguridad && datosColeccion[0].data.seguridad == "S") {
      // busca la seguridad de la coleccion para el usuario
      let seguridad = await getSeguirdad(req.body.sesionToken.coleccion, req.body.sesionToken._id, coleccion, req.body.sesionToken.urlMongo,req.body.sesionToken.idAppCliente, 'criteriosWrite')

      if (seguridad && seguridad.length > 0 && seguridad[0].data && seguridad[0].data.criteriosWrite) {
        let criteriosRespuesta = []
        for (let j = 0; j < seguridad[0].data.criteriosWrite.length; j++) {
          if (seguridad[0].data.criteriosWrite[j].estado == "A") {
            seguridad[0].data.criteriosWrite[j].data = JSON.parse(seguridad[0].data.criteriosWrite[j].data)
            const iteracionCriterio = seguridad[0].data.criteriosWrite[j].data;
            let criteriosIteracion = {}
            for (const key in iteracionCriterio) {
              // busca si tiene alguna key o valor especial
              if (Object.hasOwnProperty.call(iteracionCriterio, key)) {
                switch (iteracionCriterio[key]) {
                  case "#sesionLog._id#":
                    seguridad[0].data.criteriosWrite[j].data[key] = req.body.sesionLog._id;
                    break;

                  default:
                    break;
                }

                criteriosIteracion[key.replaceAll(':', '.')] = seguridad[0].data.criteriosWrite[j].data[key]
              }
            }
            criteriosRespuesta.push(criteriosIteracion)
          }

        }
        criterios[coleccion] = criteriosRespuesta;
      } else {
        return res.status(400).json({
          inStatus: 105,
          msgStatus:
            "no tiene permiso para acceder a la coleccion " + coleccion,
          data: [],
        });
      }
    }
    if (criterios[coleccion] && criterios[coleccion].length > 0) {
      let objetoData = await covierteObejtoString({ _id: null, data: { ...data } })
      if (!objetoData) {
        res.status(400);
        let rtaReturn = await armaReturn(400, "error evaluando la seguridad", "");
        return res.json(rtaReturn);
      }
      let respuesta = { error: false, msj: "ok", data: null };


      //valida si tiene permisos de escritura, agregado el 2023-12-01
      //////////////////////////////////////////////////////////////
      for (let j = 0; j < criterios[coleccion].length; j++) {
        let nuevoCriterio = { ...criterios[coleccion][j] };
        if (nuevoCriterio['_write']) {
          if (nuevoCriterio['_write'].toUpperCase() == "OFF") {
            res.status(400);
            let rtaReturn = await armaReturn(400, "no posee permiso de escritura", "");
            return res.json(rtaReturn);

          }
        }
      }
      //////////////////////////////////////////////////////////////
      //fin valida si tiene permisos de escritura, agregado el 2023-12-01

      for (let j = 0; j < criterios[coleccion].length; j++) {
        let nuevoCriterio = { ...criterios[coleccion][j] };
        //if(!nuevoCriterio['data.seguridad']){
        if (!nuevoCriterio['_write']) {
          const consultaAnalizada = await analizaSeguridad(
            objetoData,
            [nuevoCriterio],
            false
          );
          respuesta = consultaAnalizada;
          if (consultaAnalizada && !consultaAnalizada.error) {
            break;
          }
        }
      }
      if (respuesta.error) {
        res.status(400);
        let rtaReturn = await armaReturn(400, respuesta.msj || "error validando seguridad", "");
        return res.json(rtaReturn);
      }
    }

    return next()

  } catch (error) {
    res.status(500);
    let rtaReturn = await armaReturn(400, error.toString() || "error #catch# validando seguridad", "");
    return res.json(rtaReturn);

  }
}


async function methodPut(req, res, next) {
  try {
    const { coleccion, bodyDataPut } = req.body;
    const { _id } = req.params;
    let criterios = {};
    const datosColeccion = await getColeccionBase(req.body.sesionToken.urlMongo, coleccion, "1"); //ver version
    if (datosColeccion && datosColeccion.length > 0 && datosColeccion[0].data && datosColeccion[0].data.seguridad && datosColeccion[0].data.seguridad == "S") {

      let seguridad = await getSeguirdad(req.body.sesionToken.coleccion, req.body.sesionToken._id, coleccion, req.body.sesionToken.urlMongo,req.body.sesionToken.idAppCliente, 'criteriosWrite')

      if (seguridad && seguridad.length > 0 && seguridad[0].data && seguridad[0].data.criteriosWrite) {
        let criteriosRespuesta = []
        for (let j = 0; j < seguridad[0].data.criteriosWrite.length; j++) {
          if (seguridad[0].data.criteriosWrite[j].estado == "A") {
            seguridad[0].data.criteriosWrite[j].data = JSON.parse(seguridad[0].data.criteriosWrite[j].data)
            const iteracionCriterio = seguridad[0].data.criteriosWrite[j].data;
            let criteriosIteracion = {}
            for (const key in iteracionCriterio) {
              // busca si tiene alguna key o valor especial
              if (Object.hasOwnProperty.call(iteracionCriterio, key)) {
                switch (iteracionCriterio[key]) {
                  case "#sesionLog._id#":
                    seguridad[0].data.criteriosWrite[j].data[key] = req.body.sesionLog._id;
                    break;

                  default:
                    break;
                }
                criteriosIteracion[key.replaceAll(':', '.')] = seguridad[0].data.criteriosWrite[j].data[key]
              }
            }
            criteriosRespuesta.push(criteriosIteracion)
          }
        }
        criterios[coleccion] = criteriosRespuesta;
      } else {
        return res.status(400).json({
          inStatus: 105,
          msgStatus:
            "no tiene permiso para acceder a la coleccion " + coleccion,
          data: [],
        });
      }
    }



    if (criterios[coleccion] && criterios[coleccion].length > 0) {
      //valida si tiene permisos de escritura    
      for (let j = 0; j < criterios[coleccion].length; j++) {
        let nuevoCriterio = { ...criterios[coleccion][j] };
        if (nuevoCriterio['_write']) {
          if (nuevoCriterio['_write'].toUpperCase() == "OFF") {
            res.status(400);
            let rtaReturn = await armaReturn(400, "no posee permiso de escritura", "");
            return res.json(rtaReturn);
          }
        }
      }
      //fin valida si tiene permisos de escritura
      let objetoData = []
      for (const itemMongo of bodyDataPut.set) {
        if (itemMongo.identificador) {
          let datos = {}
          for (const key in itemMongo.data) {
            if (Object.hasOwnProperty.call(itemMongo.data, key)) {
              const element = itemMongo.data[key];
              datos[`${key.replace('.$', '[index]')}`] = element
            }
          }
          objetoData.push(datos)

        } else {
          objetoData.push({ ...itemMongo.data })
        }
      }
      for (const itemMongo of bodyDataPut.push) {
        const elementArrayObject = Object.values(itemMongo)[0];
        const objetoDataTemp = await covierteObejtoString({ data: { ...elementArrayObject } })
        let keyObjeto = Object.keys(itemMongo)[0]
        let datos = {}
        for (const key in objetoDataTemp) {
          if (Object.hasOwnProperty.call(objetoDataTemp, key)) {
            datos[`${keyObjeto}${key.replace('data.', '[index].')}`] = objetoDataTemp[key]
          }
        }
        objetoData.push(datos)
      }

      const registroAModificar = await getColeccion(coleccion, _id, req.body.sesionToken.urlMongo)
      if (!registroAModificar || registroAModificar.length <= 0) {
        res.status(400);
        let rtaReturn = await armaReturn(400, "error buscando registro a modificar", "");
        return res.json(rtaReturn);
      }
      const objetoDataRegistro = await covierteObejtoString({ _id: registroAModificar[0]._id, data: { ...registroAModificar[0].data }, estado: registroAModificar[0].estado })
      if (!objetoData || !objetoDataRegistro) {
        res.status(400);
        let rtaReturn = await armaReturn(400, "error evaluando la seguridad", "");
        return res.json(rtaReturn);
      }


      let criterioParaObjetoData = {}
      let respuesta = { error: false, msj: "ok", data: null };
      for (let j = 0; j < criterios[coleccion].length; j++) {
        let nuevoCriterio = { ...criterios[coleccion][j] };
        if (!nuevoCriterio['_write']) {
          const consultaAnalizada = await analizaSeguridad(
            objetoDataRegistro,
            [nuevoCriterio],
            false
          );
          respuesta = consultaAnalizada;
          if (consultaAnalizada && !consultaAnalizada.error) {
            criterioParaObjetoData = nuevoCriterio
            break;
          }
        }
      }
      if (respuesta.error) {
        res.status(400);
        let rtaReturn = await armaReturn(400, respuesta.msj || "error validando seguridad", "");
        return res.json(rtaReturn);
      }
      for (let i = 0; i < objetoData.length; i++) {
        const element = objetoData[i];
        const putAnalizado = await analizaSeguridad(
          element,
          [criterioParaObjetoData],
          false
        );
        if (putAnalizado.error) {
          res.status(400);
          let rtaReturn = await armaReturn(400, putAnalizado.msj || "error validando seguridad", "");
          return res.json(rtaReturn);
        }
      }
    }
    return next()

  } catch (error) {
    res.status(500);
    let rtaReturn = await armaReturn(400, error.toString() || "error #catch# validando seguridad", "");
    return res.json(rtaReturn);
  }
}


// async function methodPutValida(req, res, next) {
//   let { coleccion, _id } = req.body;
//   const isEstado = req.path.startsWith('/estado')
//   if (!isEstado) {
//     coleccion = `${coleccion}ValidaData`
//   }
//   let criterios = {};
//   const datosColeccion = await getColeccionBase(req.body.sesionToken.urlMongo, coleccion, "1"); //ver version
//   if (datosColeccion && datosColeccion.length > 0 && datosColeccion[0].data && datosColeccion[0].data.seguridad && datosColeccion[0].data.seguridad == "S") {
//     let seguridad = await getSeguirdadColeccion(req.body.sesionToken.coleccion, req.body.sesionToken._id, coleccion, 'personal', req.body.sesionToken.urlMongo);

//     if (!seguridad || !seguridad.length > 0 || !seguridad[0].data || !seguridad[0].data.criteriosWrite) {
//       // si no tiene como personal buscar en el usuario si tiene grupo, obtener el id y empezar a validar
//       const usuario = await getColeccion(req.body.sesionToken.coleccion, req.body.sesionToken._id, req.body.sesionToken.urlMongo)
//       if (usuario && usuario.length > 0 && usuario[0].data && usuario[0].data.idGrupo) {
//         seguridad = await getSeguirdadColeccion(
//           req.body.sesionToken.coleccion,
//           usuario[0].data.idGrupo,
//           coleccion,
//           'grupo',
//           req.body.sesionToken.urlMongo
//         );
//       } else {
//         seguridad = await getSeguirdadColeccion(
//           req.body.sesionToken.coleccion,
//           "#TODOS#",
//           coleccion,
//           'grupo',
//           req.body.sesionToken.urlMongo
//         );
//       }
//     }

//     if (seguridad && seguridad.length > 0 && seguridad[0].data && seguridad[0].data.criteriosWrite) {
//       let criteriosRespuesta = []
//       for (let j = 0; j < seguridad[0].data.criteriosWrite.length; j++) {
//         if (seguridad[0].data.criteriosWrite[j].estado == "A") {
//           const iteracionCriterio = seguridad[0].data.criteriosWrite[j].data;
//           let criteriosIteracion = {}
//           for (const key in iteracionCriterio) {
//             // busca si tiene alguna key o valor especial
//             if (Object.hasOwnProperty.call(iteracionCriterio, key)) {
//               switch (iteracionCriterio[key]) {
//                 case "#sesionLog._id#":
//                   seguridad[0].data.criteriosWrite[j].data[key] = req.body.sesionLog._id;
//                   break;

//                 default:
//                   break;
//               }
//               criteriosIteracion[key.replaceAll(':', '.')] = seguridad[0].data.criteriosWrite[j].data[key]
//             }
//           }
//           criteriosRespuesta.push(criteriosIteracion)
//         }
//       }
//       criterios[coleccion] = criteriosRespuesta;
//     } else {
//       return res.status(400).json({
//         inStatus: 105,
//         msgStatus:
//           "no tiene permiso para acceder a la coleccion " + coleccion,
//         data: [],
//       });
//     }
//   }

//   if (isEstado) {
//     if (criterios[coleccion] && criterios[coleccion].length > 0) {
//       const registroAModificar = await getColeccion(coleccion, _id, req.body.sesionToken.urlMongo)
//       if (!registroAModificar || registroAModificar.length <= 0) {
//         res.status(400);
//         let rtaReturn = await armaReturn(400, "error buscando registro a modificar", "");
//         return res.json(rtaReturn);
//       }
//       const objetoDataRegistro = await covierteObejtoString({ _id: registroAModificar[0]._id, data: { ...registroAModificar[0].data }, estado: registroAModificar[0].estado })
//       if (!objetoDataRegistro) {
//         res.status(400);
//         let rtaReturn = await armaReturn(400, "error evaluando la seguridad", "");
//         return res.json(rtaReturn);
//       }

//       let respuesta = { error: false, msj: "ok", data: null };
//       for (let j = 0; j < criterios[coleccion].length; j++) {
//         let nuevoCriterio = { ...criterios[coleccion][j] };
//         const consultaAnalizada = await analizaSeguridad(
//           objetoDataRegistro,
//           nuevoCriterio,
//           false
//         );
//         respuesta = consultaAnalizada;
//         if (consultaAnalizada && !consultaAnalizada.error) {
//           criterioParaObjetoData = nuevoCriterio
//           break;
//         }
//       }
//       if (respuesta.error) {
//         res.status(400);
//         let rtaReturn = await armaReturn(400, respuesta.msj || "error validando seguridad", "");
//         return res.json(rtaReturn);
//       }
//     }
//   }

//   return next()

// }

async function methodValidaRuta(req, res, next) {
  try {
    let { coleccion, _id } = req.body;
    const isEstado = req.path.startsWith('/estado')
    if (!isEstado) {
      coleccion = `${coleccion}ValidaData`
    }

    const datosColeccion = await getColeccionBase(req.body.sesionToken.urlMongo, coleccion, "1"); //ver version

    if (datosColeccion && datosColeccion.length > 0 && datosColeccion[0].data && datosColeccion[0].data.seguridad && datosColeccion[0].data.seguridad == "S") {

      let seguridad = await getSeguirdad(req.body.sesionToken.coleccion, req.body.sesionToken._id, coleccion, req.body.sesionToken.urlMongo,req.body.sesionToken.idAppCliente, 'criteriosEndPoint')

      let seguridadEncontrada = false;

      if (seguridad && seguridad.length > 0 && seguridad[0].data && seguridad[0].data.criteriosEndPoint) {
        let paths = seguridad[0].data.criteriosEndPoint.data.path ?? [];
        if (seguridad[0].data.criteriosEndPoint.estado == "A" && paths.length > 0) {
          for (let i = 0; i < paths.length; i++) {
            const path = paths[i];
            if (req.path.startsWith(path)) {
              seguridadEncontrada = true;
              break;
            }
          }
        }
      }
      if (seguridadEncontrada == false) {
        return res.status(400).json({
          inStatus: 105,
          msgStatus:
            "no tiene permiso para acceder al path " + req.path,
          data: [],
        });
      }
    }

    return next()
  } catch (error) {
    res.status(500);
    let rtaReturn = await armaReturn(400, error.toString() || "error #catch# validando seguridad", "");
    return res.json(rtaReturn);
  }


}

const validaSeguridad = async (req, res, next) => {
  try {
    // si es root no valida seguridad
    //if (req.body.sesionLog.tipoLogin == "root") {
    req.body.pasaSeguridad = true;
    if (req.body.sesionLog.tipoLogin == "R" || req.body.sesionLog.tipoLogin == "root") {
      return next()
    }

    const pathsMethodRead = ["/getKey", "/getKeyAdvanced"]; // rutas que solo se pueden leer

    let method = pathsMethodRead.includes(req.path) ? "GET" : req.method;

    switch (method) {
      case "GET":
        await methodRead(req, res, next);
        break;

      case "POST":
        await methodWrite(req, res, next);
        break;

      case "PUT":
        if (req.path.startsWith('/ValidaDataId') || req.path.startsWith('/estado')) {
          //await methodPutValida(req, res, next);
          await methodValidaRuta(req, res, next);
          break;
        }
        await methodPut(req, res, next);
        break;

      default:
        break;
    }

  } catch (error) {
    res.status(500);
    let rtaReturn = await armaReturn(500, "error interno al validar seguridad" + error.toString(), "");
    return res.json(rtaReturn);
  }
};

module.exports = {
  validaSeguridad,
};

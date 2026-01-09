const { armaReturn } = require("../helpers/funciones");
const { getColeccionBase } = require("../dataBase/coleccionBase.js");
const { getSeguirdadColeccion } = require("../dataBase/coleccionSeguridad.js");
const { getColeccion } = require("../dataBase/coleccion.js");
const mongodb = require('../dataBase/conexionMongo');
const { error } = require("pdf-lib");




async function getSeguirdad(coleccionUsuario, id, coleccion, urlMongo, idAppCliente, criterio) {
  try {
    //console.log("seguirdad -..................", coleccionUsuario, id, coleccion, urlMongo, idAppCliente, criterio);
    let seguridad = await getSeguirdadColeccion(coleccionUsuario, id, coleccion, 'personal', urlMongo, idAppCliente)
    if (!seguridad || !seguridad.length > 0 || !seguridad[0].data || !seguridad[0].data[criterio]) {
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

    //console.log("seguridad -...............", seguridad);

    return seguridad
  } catch (error) {
      console.log("seguridad -............... errrorrrrrrrrrr", error);
    return null
  }
}


async function securityGuard(req, nombreCol) {
  try {
    const reglas = [];

    const seg = await getSeguirdad(
           req.body.sesionToken.coleccion,
           req.body.sesionToken._id,
           nombreCol,
           req.body.sesionToken.urlMongo,
           req.body.sesionToken.idAppCliente,
           "criteriosRead"
    );    
    // … tu lógica de meta y getSeguirdad …
    if (seg?.[0]?.data?.criteriosRead?.length) {
      for (const cr of seg[0].data.criteriosRead) {
        
        console.log("seguridad -...............", cr);

        if (cr.estado !== "A") continue;

        // 1. parseo el JSON
        let criterio = JSON.parse(cr.data);

        // 2. reemplazo tokens
        const reemplazar = v => v === "#sesionLog._id#" ? req.body.sesionLog._id : v;
        if (Array.isArray(criterio)) {
          // si JSON.parse() te da un array, lo dejo como sub‐grupo
          reglas.push(
            criterio.map(obj =>
              Object.fromEntries(
                Object.entries(obj).map(([k, v]) => [k, reemplazar(v)])
              )
            )
          );
        } else {
          // si es un objeto simple, lo dejo suelto
          reglas.push(
            Object.fromEntries(
              Object.entries(criterio).map(([k, v]) => [k, reemplazar(v)])
            )
          );
        }
      }
    }
    console.log("seguridad -...............", reglas);  

    return reglas;
  } catch (err) {
    return { error: err.toString() };
  }
}



function traduceSpec(spec,filtroMongoColeccion) {
  // Depuración: imprimir spec recibido

  // Inicializar pipeline y validar pasos
  const pipeline = [];
  const pasos = Array.isArray(spec.pasos) ? spec.pasos : [];

  // Recorremos cada paso y traducimos al stage correspondiente
  for (const paso of pasos) {
    // if (paso.filtra) {
    //   const { campo, operador, valor } = paso.filtra;
    //   pipeline.push({ $match: { [campo]: { [`$${operador}`]: valor } } });

    if (paso.filtra) {


      const generaCondicion = ({ campo, operador, valor }) => ({ [campo]: { [`$${operador}`]: valor } });

      const condicion = paso.filtra;
      const filtroMongo = {};
        
        if (condicion.or || condicion.and) {
          if (condicion.or) {
            filtroMongo.$or = condicion.or.map(generaCondicion);
          }
          if (condicion.and) {
            filtroMongo.$and = condicion.and.map(generaCondicion);
          }
        } else {
          Object.assign(filtroMongo, generaCondicion(condicion));
        }

        // Combinar todos con $and final
      const condicionFinal = {
        $and: [
          ...(Array.isArray(filtroMongo) ? filtroMongo : [filtroMongo]),
          ...(Array.isArray(filtroMongoColeccion) ? filtroMongoColeccion : [filtroMongoColeccion])
        ]
      };
      pipeline.push({ $match: condicionFinal });

    } else if (paso.une) {
      const u = paso.une;
      pipeline.push({
        $lookup: {
          from: u.coleccion,
          localField: u.origen,
          foreignField: u.destino,
          as: u.as
        }
      });

    } else if (paso.desdobla) {
      pipeline.push({
        $unwind: {
          path: `$${paso.desdobla}`,
          preserveNullAndEmptyArrays: paso.preservaNulos === true
        }
      });

    } else if (paso.agrupa) {
      const g = paso.agrupa;
      const _id = Array.isArray(g.por)
        ? g.por.reduce((o, p) => { o[p.replace(/\./g, "_")] = `$${p}`; return o; }, {})
        : `$${g.por}`;
      const groupStage = { _id };
      const opsMap = {
        suma: '$sum', cuenta: '$sum', prom: '$avg', max: '$max',
        min: '$min', push: '$push', addToSet: '$addToSet'
      };
      for (const [alias, val] of Object.entries(g.operaciones || {})) {
        if (alias === 'cuenta' && val === true) {
          groupStage[alias] = { $sum: 1 };
        } else if (opsMap[alias]) {
          groupStage[alias] = { [opsMap[alias]]: `$${val}` };
        }
      }
      pipeline.push({ $group: groupStage });

    } else if (paso.proyecta) {
      const p = paso.proyecta;
      const proj = {};
      (p.incluye || []).forEach(f => proj[f] = 1);
      (p.excluye || []).forEach(f => proj[f] = 0);
      for (const [nuevo, viejo] of Object.entries(p.alias || {})) {
        proj[nuevo] = viejo.startsWith('$') ? viejo : `$${viejo}`;
      }
      pipeline.push({ $project: proj });

    } else if (paso.ordena) {
      pipeline.push({ $sort: { [paso.ordena.campo]: paso.ordena.direccion === 'asc' ? 1 : -1 } });

    } else if (paso.limita) {
      pipeline.push({ $limit: paso.limita });

    } else if (paso.salta || paso.skip) {
      const count = paso.salta || paso.skip;
      pipeline.push({ $skip: count });

    } else if (paso.agregaCampos) {
      pipeline.push({ $addFields: paso.agregaCampos });
    }
  }

  return pipeline;
}


const agrupacionDinamica = async (req, res) => {
  try {

    const { coleccion, pasos, debug } = req.body;
    // Construcción del pipeline

    const db = await new mongodb.MongoConexion().initDb(req.body.sesionToken.urlMongo);
    
    const filtrosSeguridad = await securityGuard(req, coleccion)
    let filtroMongoColeccion
    if (!filtrosSeguridad || !filtrosSeguridad.length) {
      filtroMongoColeccion = {};
    }else{
      function traduceFiltroSeguridad(filtro) {
        if (Array.isArray(filtro)) { // caso con AND interno
          return { $and: filtro.map(cond => traduceFiltroSeguridad(cond)) };
        } else { // caso simple
          const [key, val] = Object.entries(filtro)[0];
          if (Array.isArray(val)){
              return { [key]: { $in: val } };
          }
          return { [key]: { $eq: val } };
        }
      }
     filtroMongoColeccion = { 
        $or: filtrosSeguridad.map(f => traduceFiltroSeguridad(f)) 
    };    
  }

    const pipeline = traduceSpec({ pasos },filtroMongoColeccion);

    const docs = await db.collection(coleccion)
                         .aggregate(pipeline, { allowDiskUse: true })
                         .toArray();

    res.status(200);
    let rtaReturn = await armaReturn(200, 'ok', docs);
    if (debug) {
      rtaReturn.pipeline = pipeline;
    }
    return res.json(rtaReturn);
} catch (err) {
    res.status(500);
    let rtaReturn = await armaReturn(500, 'error', {message: err.message});
    return res.json(rtaReturn);
  }
}


module.exports = {
     agrupacionDinamica
};

// /* ───────────────────────── helpers ───────────────────────── */

// const ACTION_OPS = {
//   suma:   '$sum',
//   promedia: '$avg',
//   maximo: '$max',
//   minimo: '$min',
//   guarda: '$push',
//   primer:	'$first',
//   ultimo:	'$last',
//   cuenta: '$sum: 1',
// };



// function pathToVar(p) {           // data.idUsuario → data_idUsuario
//   return p.replace(/\./g, '_');
// }

// function parseLevels(node, out = []) {
//   // 1. El objeto debe tener UNA sola clave por nivel
//   const [ [field, cfg] ] = Object.entries(node);

//   // 2. Separa sub-nivel (agrupa) y el resto de acciones (ops)
//   if (typeof cfg !== 'object' || cfg === null) {
//     throw new Error(`La definición de "${field}" debe ser un objeto`);
//   }
//   const { agrupa, ...ops } = cfg;

//   // 3. Guarda nivel actual
//   out.push({ field, ops });

//   // 4. Baja recursivamente
//   if (agrupa) parseLevels(agrupa, out);

//   return out;       //   →  [{field, ops}, {field,ops}, …]
// }

// /* Convierte { campo: { gte:5 } } a sintaxis Mongo */
// const opMap = { gte:'$gte', lte:'$lte', gt:'$gt', lt:'$lt', ne:'$ne', in:'$in', nin:'$nin' };



// /* Normaliza filtros → array AND */
// // function normalizeAnd(f) {
// //   if (!f) return [];
// //   if (f.$and)       return [...f.$and];
// //   if (Array.isArray(f)) return [...f];
// //   return Object.entries(f).map(([k,v]) => ({ [k]: v }));
// // }
// function normalizeAnd(f) {
//   if (!f) return [];
//   if (f.$and) return [...f.$and];
//   if (Array.isArray(f)) return [...f];
//   return Object.entries(f).map(([k, v]) => ({ [k]: v }));
// }

// // function buildPipeline({ agrupacion }) {
// //   const levels = parseLevels(agrupacion);
// //   const unwinds = [], groups = [];

// //   for (let i = levels.length - 1; i >= 0; i--) {
// //     const { field, ops } = levels[i];

// //     if (ops.unwind) {
// //       const path = ops.unwind === true ? field : ops.unwind;
// //       unwinds.push({ $unwind: `$${path}` });
// //     }

// //     const g = { $group: { _id: `$${field}` } };

// //     for (const [accion, valor] of Object.entries(ops)) {
// //       if (accion === 'unwind') continue;

// //       // ── operador "cuenta" ──
// //       if (accion === 'cuenta') {
// //         g.$group.count_docs = { $sum: 1 };
// //         continue;
// //       }

// //       // ── operador "guarda" (push) ──
// //       if (accion === 'guarda') {
// //         const lista = Array.isArray(valor) ? valor : [valor];
// //         for (const p of lista) {
// //           const alias = `${pathToVar(p)}_guarda`;
// //           g.$group[alias] = { $push: `$${p}` };
// //         }
// //         continue;
// //       }

// //       // ── resto de operadores (sum, max, etc.) ──
// //       const mongoOp = ACTION_OPS[accion];
// //       if (!mongoOp) throw new Error(`Acción no soportada: ${accion}`);
// //       const lista = Array.isArray(valor) ? valor : [valor];
// //       for (const p of lista) {
// //         const alias = `${pathToVar(p)}_${accion}`;
// //         g.$group[alias] = { [mongoOp]: `$${p}` };
// //       }
// //     }

// //     if (i > 0) {
// //       const parent = levels[i - 1].field;
// //       g.$group[pathToVar(parent)] = { $first: `$${parent}` };
// //     }
// //     if (i < levels.length - 1) {
// //       const childKey = pathToVar(levels[i + 1].field) + 's';
// //       g.$group[childKey] = { $push: '$$ROOT' };
// //     }

// //     groups.push(g);
// //   }

// //   return [...unwinds, ...groups];
// // }

// function buildPipeline({ agrupacion }) {
//   const levels = parseLevels(agrupacion);
//   const unwinds = [], groups = [];

//   for (let i = levels.length - 1; i >= 0; i--) {
//     const { field, ops } = levels[i];
//     // aliasMap puede contener, por ejemplo:
//     // { cuenta: "cantidad", guarda: "descripciones", "creadoEl_max": "fechaMax" }
//     const aliasMap = ops.alias || {};

//     if (ops.unwind) {
//       const path = ops.unwind === true ? field : ops.unwind;
//       unwinds.push({ $unwind: `$${path}` });
//     }

//     const g = { $group: { _id: `$${field}` } };

//     for (const [accion, valor] of Object.entries(ops)) {
//       if (accion === 'unwind' || accion === 'agrupa' || accion === 'alias')
//         continue;

//       // ── CUENTA ──
//       if (accion === 'cuenta') {
//         // usa aliasMap.cuenta si existe, sino 'count_docs'
//         const alias = aliasMap.cuenta || 'count_docs';
//         g.$group[alias] = { $sum: 1 };
//         continue;
//       }

//       // ── GUARDA ──
//       if (accion === 'guarda') {
//         const lista    = Array.isArray(valor) ? valor : [valor];
//         const baseName = aliasMap.guarda; // si viene alias.guarda
//         for (const p of lista) {
//           // si aliasMap.guarda está definido, lo uso como nombre de campo
//           // si no, construyo `${pathToVar(p)}_guarda`
//           const alias = baseName
//             ? baseName
//             : `${pathToVar(p)}_guarda`;
//           g.$group[alias] = { $push: `$${p}` };
//         }
//         continue;
//       }

//       // ── OTROS (sum, max, etc.) ──
//       const mongoOp = ACTION_OPS[accion];
//       if (!mongoOp) throw new Error(`Acción no soportada: "${accion}"`);

//       const lista = Array.isArray(valor) ? valor : [valor];
//       for (const p of lista) {
//         // key por defecto, p_ejemplo: 'creadoEl_max'
//         const key   = `${pathToVar(p)}_${accion}`;
//         // si ops.alias tiene un campo con ese key, lo uso; si no, uso key
//         const alias = aliasMap[key] || key;
//         g.$group[alias] = { [mongoOp]: `$${p}` };
//       }
//     }

//     // Propagar valor del padre para el siguiente nivel
//     if (i > 0) {
//       const parent = levels[i - 1].field;
//       g.$group[pathToVar(parent)] = { $first: `$${parent}` };
//     }
//     // Anidar resultado del hijo
//     if (i < levels.length - 1) {
//       const childKey = pathToVar(levels[i + 1].field) + 's';
//       g.$group[childKey] = { $push: '$$ROOT' };
//     }

//     groups.push(g);
//   }

//   return [...unwinds, ...groups];
// }

// /* ───────────────── Express handler ───────────────── */


// // const agrupacionDinamica = async (req, res) => {
// //   try {

// //     const { coleccion, filtros = {}, agrupacion } = req.body;
// //     if (!coleccion || !agrupacion) {
// //       return res.status(400).json({ error: 'coleccion y agrupacion son requeridos' });
// //     }
// //     // 1) AND group de los filtros del body
// //     const filtrosAND = normalizeAnd(filtros); // [{campo:valor},…]
// //     const andConds = filtrosAND.map(cond => buildMatch(cond));

// //     // 2) OR group de las reglas de seguridad
// //     const filtrosMongo = await securityGuard(req, coleccion, {});
// //     const orConds = filtrosMongo.map(rule => {
// //       if (Array.isArray(rule)) {
// //         // si es [ {c1:v1}, {c2:v2} ] → AND interno
// //         return { 
// //           $and: rule.map(cond => buildMatch(cond)) 
// //         };
// //       } else {
// //         // si es {c: v} → OR simple
// //         return buildMatch(rule);
// //       }
// //     });

// //     // 3) armo el matchStage con AND de ambos grupos
// //     const matchStage = [{
// //       $match: {
// //         $and: [
// //           { $and: andConds },
// //           { $or:  orConds }
// //         ]
// //       }
// //     }];

// //     /* pipeline completo */
// //     const pipeline = [...matchStage, ...buildPipeline({ agrupacion })];

// //     /* ejecuta */
// //     const db = await new mongodb.MongoConexion().initDb(req.body.sesionToken.urlMongo);
// //     const docs = await db.collection(coleccion)
// //                          .aggregate(pipeline, { allowDiskUse: true })
// //                          .toArray();


// // //    return res.json({ collection: coleccion, aggregate: { pipeline, options: { allowDiskUse: true } }, data: docs });
// //     res.status(200);
// //     let rtaReturn = await armaReturn(200, 'ok', docs);
// //     rtaReturn.pipeline = pipeline;
// //     return res.json(rtaReturn);
 
// //   } catch (e) {
// //       res.status(500);
// //       let rtaReturn = await armaReturn(500, 'nok', {error: e.toString()});
// //       return res.json(rtaReturn);
// //   }
// // };

// // const agrupacionDinamica = async (req, res) => {
// //   try {
// //     const { coleccion, filtros = {}, agrupacion } = req.body;
// //     if (!coleccion || !agrupacion) {
// //       return res
// //         .status(400)
// //         .json({ error: 'coleccion y agrupacion son requeridos' });
// //     }

// //     // 1) AND interno de filtros del cliente
// //     const filtrosAND = normalizeAnd(filtros);
// //     const andConds   = filtrosAND.map((c) => buildMatch(c));

// //     // 2) OR mixto de reglas de seguridad
// //     const rawSeg   = await securityGuard(req, coleccion);
// //     const orConds  = rawSeg.map((r) => {
// //       if (Array.isArray(r)) {
// //         // ← este objeto es exactamente tu bloque:
// //         return {
// //           $and: r.map((c) => buildMatch(c))
// //         };
// //       }
// //       return buildMatch(r);
// //     });

// // // 3) Solo armo matchStage si hay condiciones
// //     let matchStage = [];
// //     if (andConds.length > 0 || orConds.length > 0) {
// //       let criterio = {};

// //       if (andConds.length > 0 && orConds.length > 0) {
// //         // Ambos: AND(clientFilters) Y OR(securityRules)
// //         criterio.$and = [
// //           { $and: andConds },
// //           { $or:  orConds  }
// //         ];
// //       } else if (andConds.length > 0) {
// //         // Solo AND(client)
// //         criterio.$and = andConds;
// //       } else {
// //         // Solo OR(security)
// //         criterio.$or = orConds;
// //       }

// //       matchStage = [{ $match: criterio }];
// //     }

// //     // 4) pipeline completo
// //     const pipeline = [...matchStage, ...buildPipeline({ agrupacion })];

// //     // 5) ejecutar y devolver
// //     const db   = await new mongodb.MongoConexion().initDb(
// //       req.body.sesionToken.urlMongo
// //     );
// //     const docs = await db
// //       .collection(coleccion)
// //       .aggregate(pipeline, { allowDiskUse: true })
// //       .toArray();

// //     res.status(200);
// //     const rtaReturn = await armaReturn(200, 'ok', docs);
// //     return res.json(rtaReturn);
// //   } catch (e) {
// //     res.status(500);
// //     const rtaReturn = await armaReturn(500, 'nok', { error: e.toString() });
// //     return res.json(rtaReturn);
// //   }
// // };

// // function buildMatch(obj = {}) {
// //   const out = {};
// //   for (const [k,v] of Object.entries(obj)) {
// //     if (typeof v === 'object' && Object.keys(v).some(x=>x.startsWith('$'))) { out[k]=v; continue; }
// //     if (typeof v === 'object') {
// //       out[k] = Object.fromEntries(Object.entries(v).map(([op,val]) => [opMap[op], val]));
// //     } else out[k]=v;
// //   }
// //   return out;
// // }

// const agrupacionDinamica = async (req, res) => {
//   try {
//     const {
//       coleccion,
//       filtros = {},
//       agrupacion,
//       lookups = []
//     } = req.body;

//     if (!coleccion || !agrupacion) {
//        return res
//         .status(400)
//          .json({ error: 'coleccion y agrupacion son requeridos' });
//     }

//     // // 1) preparar filtros cliente
//     const andConds = normalizeAnd(filtros).map(buildMatch);

//     // // 2) seguridad: principal + cada lookup.from
//     const coleccionesParaSeg = [
//        coleccion,
//        ...new Set(lookups.map((lk) => lk.from))
//     ];
//     const reglasPorCol = await securityGuard(req, coleccionesParaSeg);

//     // // 3) armar $match principal
//     const orBase = (reglasPorCol[coleccion] || []).map((r) =>
//        Array.isArray(r)
//          ? { $and: r.map(buildMatch) }
//          : buildMatch(r)
//     );

//     // const matchParts = [];
//     if (andConds.length) matchParts.push({ $and: andConds });
//     if (orBase.length)  matchParts.push({ $or:  orBase  });

//     const matchStage = matchParts.length
//        ? [{ $match: { $and: matchParts } }]
//        : [];

//     // // 4) armar stages de $lookup (inyectando seguridad)
//     const lookupStages = lookups.map((lk) => {
//        const reglas = reglasPorCol[lk.from] || [];
//        const orSeg  = reglas.map((r) =>
//        Array.isArray(r)
//           ? { $and: r.map(buildMatch) }
//           : buildMatch(r)
//        );

//     //   // Si viene let+expr+project usamos pipeline
    
//     //   // En otro caso, lookup clásico
//        return {
//          $lookup: {
//            from:         lk.from,
//            localField:   lk.localField,
//            foreignField: lk.foreignField,
//            as:           lk.as
//          }
//        };
//      });

//     // // 5) armar pipeline completo
//     const pipeline = [
//       ...matchStage,
//       ...lookupStages,
//       ...buildPipeline({ agrupacion })
//     ];

//     // 6) ejecutar y devolver

//     const db   = await new mongodb.MongoConexion().initDb(req.body.sesionToken.urlMongo);
//     const docs = await db.collection(coleccion)
//                           .aggregate(pipeline, { allowDiskUse: true })
//                           .toArray();

//     const rta = await armaReturn(200, 'ok', docs);
//     rta.pipeline = pipeline;
//     return res.status(200).json(rta);
  
//   } catch (e) {
//     const rta = await armaReturn(500, 'nok', { error: e.toString() });
//     return res.status(500).json(rta);
//   }
// };


// function buildMatch(cond) {
//   const [[field, value]] = Object.entries(cond);
//   if (Array.isArray(value)) {
//     return { [field]: { $in: value } };
//   }
//   if (value && typeof value === 'object' &&
//       Object.keys(value).some(k => k.startsWith('$'))) {
//     return { [field]: value };
//   }
//   return { [field]: value };
// }

// // async function securityGuard(req, nombreCol, filtrosIn) {
// //   try {
// //     const reglas = [];

// //     const seg = await getSeguirdad(
// //            req.body.sesionToken.coleccion,
// //            req.body.sesionToken._id,
// //            nombreCol,
// //            req.body.sesionToken.urlMongo,
// //            req.body.sesionToken.idAppCliente,
// //            "criteriosRead"
// //     );    
// //     // … tu lógica de meta y getSeguirdad …
// //     if (seg?.[0]?.data?.criteriosRead?.length) {
// //       for (const cr of seg[0].data.criteriosRead) {
// //         if (cr.estado !== "A") continue;

// //         // 1. parseo el JSON
// //         let criterio = JSON.parse(cr.data);

// //         // 2. reemplazo tokens
// //         const reemplazar = v => v === "#sesionLog._id#" ? req.body.sesionLog._id : v;
// //         if (Array.isArray(criterio)) {
// //           // si JSON.parse() te da un array, lo dejo como sub‐grupo
// //           reglas.push(
// //             criterio.map(obj =>
// //               Object.fromEntries(
// //                 Object.entries(obj).map(([k, v]) => [k, reemplazar(v)])
// //               )
// //             )
// //           );
// //         } else {
// //           // si es un objeto simple, lo dejo suelto
// //           reglas.push(
// //             Object.fromEntries(
// //               Object.entries(criterio).map(([k, v]) => [k, reemplazar(v)])
// //             )
// //           );
// //         }
// //       }
// //     }

// //     return reglas;
// //   } catch (err) {
// //     return { error: err.toString() };
// //   }
// // }

// // async function securityGuard(req, nombreCol) {
// //   try {
// //     const reglas = [];
// //     const seg = await getSeguirdad(
// //       req.body.sesionToken.coleccion,
// //       req.body.sesionToken._id,
// //       nombreCol,
// //       req.body.sesionToken.urlMongo,
// //       req.body.sesionToken.idAppCliente,
// //       'criteriosRead'
// //     );

// //     if (seg?.[0]?.data?.criteriosRead?.length) {
// //       for (const cr of seg[0].data.criteriosRead) {
// //         if (cr.estado !== 'A') continue;

// //         const raw = JSON.parse(cr.data);

// //         // reemplazar ahora maneja escalares y arrays
// //         const reemplazar = v => {
// //           if (Array.isArray(v)) {
// //             return v.map(item =>
// //               item === '#sesionLog._id#'
// //                 ? req.body.sesionLog._id
// //                 : item
// //             );
// //           }
// //           return v === '#sesionLog._id#'
// //             ? req.body.sesionLog._id
// //             : v;
// //         };

// //         // Si es un array de objetos → cada objeto es un criterio y va en AND interno
// //         if (Array.isArray(raw)) {
// //           reglas.push(
// //             raw.map(obj =>
// //               Object.fromEntries(
// //                 Object.entries(obj).map(([k, v]) => [k, reemplazar(v)])
// //               )
// //             )
// //           );

// //         // Si es un objeto con múltiples claves → lo tramo a sub‐array AND
// //         } else if (typeof raw === 'object' && Object.keys(raw).length > 1) {
// //           const subAnd = Object.entries(raw).map(([k, v]) => ({
// //             [k]: reemplazar(v),
// //           }));
// //           reglas.push(subAnd);

// //         // Objeto con una sola clave → criterio simple
// //         } else {
// //           const [[k, v]] = Object.entries(raw);
// //           reglas.push({ [k]: reemplazar(v) });
// //         }
// //       }
// //     }

// //     return reglas;
// //   } catch (err) {
// //     throw new Error(`securityGuard: ${err}`);
// //   }
// // }

// /**
//  * securityGuard puede recibir un string o un array de nombres de colección.
//  * Devuelve un objeto:
//  * {
//  *   nombreCol1: [ /* reglas para col1 * / ],
//  *   nombreCol2: [ /* reglas para col2 * / ],
//  *   ...
//  * }
//  */
// async function securityGuard(req, colecciones) {
//   const lista = Array.isArray(colecciones)
//     ? colecciones
//     : [colecciones];

//   const resultados = {};
//   for (const col of lista) {
//     const seg = await getSeguirdad(
//       req.body.sesionToken.coleccion,
//       req.body.sesionToken._id,
//       col,
//       req.body.sesionToken.urlMongo,
//       req.body.sesionToken.idAppCliente,
//       'criteriosRead'
//     );

//     const reglas = [];
//     if (seg?.[0]?.data?.criteriosRead?.length) {
//       for (const cr of seg[0].data?.criteriosRead) {
//         if (cr.estado !== 'A') continue;
//         const raw = JSON.parse(cr.data);

//         const reemplazar = v => {
//           if (Array.isArray(v)) return v.map(x =>
//             x === '#sesionLog._id#'
//               ? req.body.sesionLog._id
//               : x
//           );
//           return v === '#sesionLog._id#'
//             ? req.body.sesionLog._id
//             : v;
//         };

//         let regla;
//         if (Array.isArray(raw)) {
//           // AND interno
//           regla = raw.map(obj =>
//             Object.fromEntries(
//               Object.entries(obj).map(([k, v]) => [k, reemplazar(v)])
//             )
//           );
//         } else if (
//           typeof raw === 'object' &&
//           Object.keys(raw).length > 1
//         ) {
//           // objeto multi‐campo → AND interno
//           regla = Object.entries(raw).map(([k, v]) => ({
//             [k]: reemplazar(v)
//           }));
//         } else {
//           // simple
//           const [[k, v]] = Object.entries(raw);
//           regla = { [k]: reemplazar(v) };
//         }
//         reglas.push(regla);
//       }
//     }

//     resultados[col] = reglas;
//   }
//   return resultados;
// }

// async function getSeguirdad(coleccionUsuario, id, coleccion, urlMongo, idAppCliente, criterio) {
//   try {
//     //console.log("seguirdad -..................", coleccionUsuario, id, coleccion, urlMongo, idAppCliente, criterio);
//     // busca la seguridad de la coleccion para el usuario
//     let seguridad = await getSeguirdadColeccion(coleccionUsuario, id, coleccion, 'personal', urlMongo, idAppCliente)
//     if (!seguridad || !seguridad.length > 0 || !seguridad[0].data || !seguridad[0].data[criterio]) {
//       // si no tiene como personal buscar en el usuario si tiene grupo, obtener el id y empezar a validar
//       const usuario = await getColeccion(coleccionUsuario, id, urlMongo)
//       if (usuario && usuario.length > 0 && usuario[0].data && usuario[0].data.idGrupo) {
//         seguridad = await getSeguirdadColeccion(
//           coleccionUsuario,
//           usuario[0].data.idGrupo,
//           coleccion,
//           'grupo',
//           urlMongo,
//           idAppCliente
//         );
//       }
//       if (!seguridad || !seguridad.length > 0 || !seguridad[0].data || !seguridad[0].data[criterio]) {
//         seguridad = await getSeguirdadColeccion(
//           coleccionUsuario,
//           "#TODOS#",
//           coleccion,
//           'grupo',
//           urlMongo,
//           idAppCliente
//         );
//       }
//     }

//     //console.log("seguridad -...............", seguridad);

//     return seguridad
//   } catch (error) {
//       console.log("seguridad -............... errrorrrrrrrrrr", error);
//     return null
//   }
// }


// module.exports = { agrupacionDinamica };








// // /* ─────────────── buildPipeline (unwinds primero) ─────────────── */
// // function buildPipeline({ agrupacion }) {
// //   const levels = parseLevels(agrupacion);        // externo → interno
// //   const unwinds = [];
// //   const groups  = [];

// //   for (let i = levels.length-1; i >= 0; i--) {   // interno → externo p/ grupos
// //     const { field, ops } = levels[i];

// //     /* recolectar unwinds */
// //     if (ops.unwind) {
// //       const path = ops.unwind === true ? field : ops.unwind;
// //       unwinds.push({ $unwind: `$${path}` });
// //     }

// //     /* grupo */
// //     const g = { $group: { _id: `$${field}` } };

// //     for (const [accion, campos] of Object.entries(ops)) {
// //       if (accion === 'unwind' || accion === 'agrupa') continue;

// //       /* contador */
// //       if (accion === 'cuenta') {
// //         g.$group['count_docs'] = { $sum: 1 };
// //         continue;
// //       }

// //       const mongoOp = ACTION_OPS[accion];
// //       if (!mongoOp) throw new Error(`Acción no soportada: ${accion}`);

// //       for (const p of Array.isArray(campos) ? campos : [campos]) {
// //         g.$group[`${pathToVar(p)}_${accion}`] = { [mongoOp]: `$${p}` };
// //       }
// //     }

// //     /* propagar clave padre y anidar hijos */
// //     if (i > 0) {
// //       const parent = levels[i-1].field;
// //       g.$group[pathToVar(parent)] = { $first: `$${parent}` };
// //     }
// //     if (i < levels.length-1) {
// //       const childKey = pathToVar(levels[i+1].field) + 's';
// //       g.$group[childKey] = { $push: '$$ROOT' };
// //     }

// //     groups.push(g);
// //   }

// //   return [...unwinds, ...groups];   // unwinds primero
// // }

// // /* ─────────────────── Express handler ─────────────────── */

// // const agrupacionDinamica = async (req, res) => {
// //   try {
// //     const { coleccion, filtros={}, agrupacion } = req.body;
// //     if (!coleccion || !agrupacion) {
// //       return res.status(400).json({ error:'coleccion y agrupacion son requeridos' });
// //     }

// //     /* filtros → $match */
// //     const filtrosAND = normalizeAnd(filtros);
// //     const matchStage = filtrosAND.length ? [{ $match:{ $and: filtrosAND.map(buildMatch) } }] : [];

// //     /* pipeline completo */
// //     const pipeline = [
// //       ...matchStage,
// //       ...buildPipeline({ agrupacion })
// //     ];

// //     /* conecta a Mongo y ejecuta */
// //     const db = await new mongodb.MongoConexion().initDb(req.body.sesionToken.urlMongo);
// //     const docs = await db.collection(coleccion).aggregate(pipeline, { allowDiskUse:true }).toArray();

// //     return res.json({ collection:coleccion, aggregate:{ pipeline, options:{ allowDiskUse:true } }, data:docs });
// //   } catch (e) {
// //     console.error(e);
// //     res.status(500).json({ error:e.toString() });
// //   }
// // };

// // module.exports = { agrupacionDinamica };


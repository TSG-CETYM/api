const fs = require("fs");
const path = require("path");

const guardaCsv = async (req, res, next) => {
  try {
    const filePath = path.join(__dirname, "datosGetKey.csv");

    const { consulta, coleccion, ordenar, limit, skip, concatenar, sample, hash, project } = req.body

    const datosToSave = JSON.stringify({ consulta, coleccion, ordenar, limit, skip, concatenar, sample, hash, project }).replace(/\"/g, '""');

    // Si no existe el archivo lo crea
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, `"${datosToSave}",`);
      return next();
    }

    // lee el archivo
    const read = fs.readFileSync(filePath, "utf-8");

    // Busca la ultima linea del archivo
    const lastLine = read.split("\n").filter(Boolean).pop();

    if (!lastLine && req.body.pasaSeguridad === undefined) {
      fs.writeFileSync(filePath, `"${datosToSave}",`);
      return next();
    }

    const lastLineArray = lastLine.split(",");

    // Verifico que la segunda posicion del array este con informacion
    if (lastLineArray[lastLineArray.length - 1] == "" && req.body.pasaSeguridad) {
      fs.writeFileSync(filePath, `${read}"${datosToSave}"`);
    } else if (req.body.pasaSeguridad == undefined) {
      // Si la segunda posicion del array tiene informacion agrego una nueva linea
      fs.appendFileSync(filePath, `\n"${datosToSave}",`);
    }

    return next();

  } catch (error) {
    return next();
  }
};





function truncarTexto(texto, longitudMaxima) {
  if (texto.length <= longitudMaxima) {
    return texto;
  }
  return texto.substring(0, longitudMaxima);
}


function obtenerIpUsuario(req) {
  let ip =
    (req.headers['x-forwarded-for'] || '')  // Puede ser un listado de IPs
      .split(',').shift().trim()             // Toma la primera IP del listado
    || req.connection?.remoteAddress
    || req.socket?.remoteAddress
    || req.connection?.socket?.remoteAddress
    || req.ip; // req.ip es la forma estándar de Express

  return ip;
}


const guardaCsv666 = async (req) => {
  try {
    console.log('acaaa');

    const filePath = path.join(__dirname, "datosError666.csv");

    const datosToSave = JSON.stringify({ ipuser: obtenerIpUsuario(req), path: req.path, method: req.method, headers: req.headers, body: truncarTexto(JSON.stringify(req.body),100) }).replace(/\"/g, '""');

    // Si no existe el archivo lo crea
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, `"${datosToSave}",`);
      return next();
    }

    // lee el archivo
    const read = fs.readFileSync(filePath, "utf-8");

    // Busca la ultima linea del archivo
    const lastLine = read.split("\n").filter(Boolean).pop();

    if (!lastLine) {
      fs.writeFileSync(filePath, `"${datosToSave}",`);
      return true
    }


    // Verifico que la segunda posicion del array este con informacion
    fs.appendFileSync(filePath, `\n"${datosToSave}",`);


    return true

  } catch (error) {
    console.log(error);
    return false
  }
};
module.exports = { guardaCsv, guardaCsv666 };

const { armaReturn } = require("../helpers/funciones");
const { v4: uuidv4} = require('uuid');
const path = require('path');
const fs = require('fs');

const subeArchivo = async (req = request,res = response) => {
    const data = res.req.file;
    if(data){
        res.status(200);
        let rtaReturn = await armaReturn(200,'ok',data)
        return res.json(rtaReturn)            
    }
    res.status(500);
    let rtaReturn = await armaReturn(400,'archivo no soportado','')
    return res.json(rtaReturn)            
}



const streaming = async (req = request,res = response) => {
    try {
    const {fileId, fileName, fileFolder = 'publico/', totalChunks } = req.body;    

    // Si se reciben los datos del archivo finaliza la carga y genera el archivo
    if (fileId && fileName && totalChunks) {
        if (!fileFolder.endsWith('/')) {
            fileFolder += '/';
        }
        // uscar el directorio temporal con el fileId
        const tempDir = `${process.env.BASE_PATH_PUBLICO_Y_PRIVADO}/${fileFolder}${fileId}`

        if (!fs.existsSync(tempDir)){
            res.status(400);
            let rtaReturn = await armaReturn(400,'Error no existe fileId','')
            return res.json(rtaReturn)
        }

        const files = fs.readdirSync(tempDir);
        const chunkFiles = files.filter(f => f.startsWith('part_'));

        // Revisa si todos los chunks han sido recibidos
        if (chunkFiles.length != totalChunks) {
            // elimina la carpeta temporal si no se recibieron todos los chunks
            fs.rm(tempDir, { recursive: true }, (err) => {}); 
            res.status(400);
            let rtaReturn = await armaReturn(400,'Error no coincide el totalChunks','')
            return res.json(rtaReturn)
        }

        // Crea un archivo con el nombre final del archivo
        const fileNamePath = `${fileId}_${fileName}`;

        // Crea el archivo final
        // const filePath = path.join(__dirname, `../${fileFolder}${fileNamePath}`);
        const filePath = `${process.env.BASE_PATH_PUBLICO_Y_PRIVADO}/${fileFolder}${fileNamePath}`

        const writeStream = fs.createWriteStream(filePath);
        
        // crea una promesa que se resuelve cuando se termina de escribir el archivo o si hay un error
        const writeStreamPromise = await new Promise(async (resolve, reject) => {
            
            writeStream.on('finish', () => {resolve(true);});
            writeStream.on('error', (err) => {resolve(false);});

            // itera las partes y las carga al archivo final
            for (let i = 0; i < chunkFiles.length; i++) {
                const chunkPath = path.join(tempDir, `part_${i}`);
                const data = fs.readFileSync(chunkPath);
                writeStream.write(data);
                fs.unlink(chunkPath, (err) => {
                    if (err) resolve(false)
                });  // elimina el chunk una vez que se ha escrito en el archivo final
            }
            writeStream.end();    
        })

        // Elimina el directorio temporal
        fs.rm(tempDir, { recursive: true, force: true }, (err) => {});  

        if (!writeStreamPromise) {
            res.status(400);
            let rtaReturn = await armaReturn(400,'Error escribiendo archivo','')
            return res.json(rtaReturn)
        }
        
        res.status(200);
        let rtaReturn = await armaReturn(200,'ok',{fileName:fileNamePath, path:`${fileFolder}${fileNamePath}`})
        return res.json(rtaReturn)
    }
    
    // Si no se reciben los datos del archivo

    // genera un uuid unico para la carga del archivo   
    const uuid = uuidv4();
 
    // Crea un directorio temporal para guardar el archivo con ese uuid
    const tempDir = `${process.env.BASE_PATH_PUBLICO_Y_PRIVADO}/publico/${uuid}`
 
    // archivo encargado de guardar el tamaño del directorio
    const jsonFile = {
        size: 0,
    };

    // Crea el directorio si no existe
    if (!fs.existsSync(tempDir)){
        fs.mkdirSync(tempDir, { recursive: true });
        // Crea un archivo json con los datos del archivo
        fs.writeFileSync(path.join(tempDir, 'size.json'), JSON.stringify(jsonFile));
    }
     
     // Retorna el id del directorio creado
     res.status(200);
     let rtaReturn = await armaReturn(200,'ok',{id:uuid})
     return res.json(rtaReturn)            
 
    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(400,'Error generando directorio','')
        return res.json(rtaReturn)            
    }
 }

module.exports = {
    subeArchivo,
    streaming
}
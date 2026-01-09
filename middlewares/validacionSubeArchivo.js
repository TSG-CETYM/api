const { response } = require('express');
const multer = require("multer");
const path = require('path');
const fs = require('fs');

const crypto = require('crypto');


const storage = multer.diskStorage({
    destination:(req,file,cb) =>{

        if (req.headers['destinoimagen'] === 'publico'){
            cb(null,`${process.env.BASE_PATH_PUBLICO_Y_PRIVADO}/publico`)
        }
        if (req.headers['destinoimagen'] === 'privado'){
            cb(null,`${process.env.BASE_PATH_PUBLICO_Y_PRIVADO}/publico`)
        }        
    },
    filename:(req,file,cb)=>{
        const nombreArchivo = crypto.createHmac('sha256', process.env.SECRETORPRIVATEKEY)
        .update(Date.now() + Math.random() + file.originalname)
        .digest('hex');
        cb(null,nombreArchivo + path.extname(file.originalname))
    },
})

const uploadFilter = function(req, file, cb) {
    try {
        let destinoImagen = "error"
        let tamanoMaximoImagen = 0
        let Imagensoportada = []
        
        if (req.headers['destinoimagen'] === 'publico'){
            destinoImagen = 'publico';
            Imagensoportada = process.env.imagenePublicasSoportada;
            tamanoMaximoImagen = process.env.imagenePublicasTamanoSoportado;
        }

        if (req.headers['destinoimagen'] === 'privado'){
            destinoImagen = 'privado'
            Imagensoportada = process.env.imagenePrivadasSoportada;
            tamanoMaximoImagen = process.env.imagenePrivadasTamanoSoportado;
        }

        
        if(destinoImagen === "error"){
            return cb(null, false);
        }
    
        const tamanoImagenActual = parseInt(req.headers['content-length']);
        if (tamanoImagenActual > tamanoMaximoImagen) {
          return cb(null, false);
        }

        
        if(Imagensoportada.indexOf(path.extname(file.originalname).toLowerCase()) == -1){
            return cb(null, false);
        }
    
        return  cb(null, true);       
        
    } catch (error) {
        
        return cb(null, false)
        
    }

}


const uploadFile = multer({ storage: storage ,fileFilter: uploadFilter});

//res.req.file


const storageStreaming = multer.diskStorage({
    destination:(req,file,cb) =>{
        try {
            const uuid = req.params.id
            // busca si existe directorio con el id y su archivo size
            const tempDir = `${process.env.BASE_PATH_PUBLICO_Y_PRIVADO}/publico/${uuid}`
            const jsonDir = path.join(tempDir, 'size.json');

            if (!fs.existsSync(tempDir) || !fs.existsSync(jsonDir)){
                // si no existe retorna error
                const error = new Error('El id especificado no existe');
                return cb(error, null);
            }

            // comprueba el tamaño del directorio
            const jsonFile = JSON.parse(fs.readFileSync(jsonDir));
            // suma el tamaño del file a subir al valor size guardado en el JSON
            jsonFile.size += parseInt(req.headers['content-length']);
            // si el tamaño del directorio es mayor a MAXSIZEFILE retorna error
            if (jsonFile.size > process.env.MAXSIZEFILE){
                fs.rm(tempDir, { recursive: true }, (err) => {}); 
                const errorSize = new Error('El Id ya supera el tamaño permitido');
                return cb(errorSize, null);
            }
            // guarda el nuevo tamaño en el JSON
            fs.writeFileSync(path.join(tempDir, 'size.json'), JSON.stringify(jsonFile));
            cb(null, `${process.env.BASE_PATH_PUBLICO_Y_PRIVADO}/publico/${uuid}`);    
        } catch (error) {
            return cb(error, null);
        }
        
    },
    filename: function (req, file, cb) {
        cb(null, file.originalname);
    }
})

const uploadStreaming = multer({ storage: storageStreaming });


module.exports = {
    uploadFile,
    uploadStreaming
}
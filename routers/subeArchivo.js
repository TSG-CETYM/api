const { Router } = require('express');
const {uploadFile, uploadStreaming} = require('../middlewares/validacionSubeArchivo')
const {validaToken} = require('../middlewares/validacionToken');
const { subeArchivo, streaming } = require('../controllers/subeArchivo');

const router = Router();

router.post('/',[validaToken],[uploadFile.single('file')],subeArchivo );


router.post('/streaming',[validaToken], streaming );


router.put('/:id',[validaToken],[uploadStreaming.single('file')],subeArchivo );




module.exports = router;
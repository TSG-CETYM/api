const { Router } = require('express');
const {validaTokenLink,validaToken} = require('../middlewares/validacionToken');
const {postColeccionValidaDataLink,getColeccionValidaDataLink} = require('../controllers/coleccionValidaDataLink');
const router = Router();


router.post('/', [validaToken] , postColeccionValidaDataLink );
router.get('/', [validaTokenLink] , getColeccionValidaDataLink );

module.exports = router;
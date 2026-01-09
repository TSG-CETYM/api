const { Router } = require('express');
const {validaToken} = require('../middlewares/validacionToken');
const router = Router();
const {scopeGet} = require('../controllers/scope');


router.get('/', [validaToken] , scopeGet); 

router.get('/:idScope', [validaToken] , scopeGet); 


module.exports = router;
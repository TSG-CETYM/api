
const { Router } = require('express');

const {validaToken,validaSeguridadColeccion,validaTokenSinRefreshToken} = require('../middlewares/validacionToken');
const {validaDatos} = require('../middlewares/validaData');
const {validaSeguridad} = require('../middlewares/validaSeguridad');
const {guardaCsv} = require('../middlewares/guardaCsv');

const {coleccionPost,coleccionPut,coleccionPostKey,
    coleccionPutEstado,coleccionGetValidaData,coleccionGetValidaDataId,PutValidaDataId,
    coleccionGetValidaDataPendientes,
    coleccionGetSesionesActivas,coleccionCerrarSesion,coleccionGetSesionAppCliente,getPerfilColeccion,
    getKeyAdvanced
} = require('../controllers/coleccion');







const router = Router();



router.post('/',[validaToken], [validaDatos],[validaSeguridad], coleccionPost ); 

router.put('/estado', [validaToken], [validaDatos],[validaSeguridad], coleccionPutEstado );

router.put('/:_id',  [validaToken],[validaDatos],[validaSeguridad], coleccionPut );

//router.delete('/:_id', [validaToken],coleccionDelete ); 
router.post('/getKey', [validaToken], [guardaCsv], [validaSeguridad], [guardaCsv], coleccionPostKey );

router.post('/getKeyAdvanced',[validaToken], [validaSeguridad], getKeyAdvanced ); // Get key con opciones avanzadas para reportes o mas

router.get('/getValidaDataAll/:_id',[validaToken],coleccionGetValidaData );
router.get('/getValidaDataId/:idValidacion',coleccionGetValidaDataId );
router.get('/getValidaDataPendientes', [validaToken],coleccionGetValidaDataPendientes );
router.get('/sesionesActivas', [validaToken], coleccionGetSesionesActivas );
router.get('/sesionAppCliente/:idAppCliente',[validaToken],coleccionGetSesionAppCliente );

router.get('/cerrarSesionColeccion', [validaTokenSinRefreshToken], coleccionCerrarSesion );
router.get('/getPerfilColeccion', [validaTokenSinRefreshToken], getPerfilColeccion );

router.put('/ValidaDataId/:idValidacion', [validaToken], [validaDatos], [validaSeguridad],PutValidaDataId );





module.exports = router;
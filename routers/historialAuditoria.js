const { Router } = require('express');
const { validaToken } = require('../middlewares/validacionToken');
const { validaDatos } = require('../middlewares/validaData');
const { validaSeguridad } = require('../middlewares/validaSeguridad');
const router = Router();

const {
  getRegistrosParaAuditar,
  historialAuditoria,
  agregaRespuestaAuditoria,
  cancelarAuditoria,
  generaPdfInformeController,
  getInformeAuditoria,
  asignaAuditoriaController
} = require('../controllers/historialAuditoria');

router.post('/getAuditorias', [validaToken], getRegistrosParaAuditar);
router.post('/auditoria', [validaToken, validaDatos, validaSeguridad], historialAuditoria);
router.post('/respuestaAuditoria', [validaToken], agregaRespuestaAuditoria);
router.post('/cancelaAuditoria', [validaToken], cancelarAuditoria);
router.post('/generaReporteAuditoria', [validaToken], generaPdfInformeController);
router.post('/reporteAuditoria', [validaToken], getInformeAuditoria);
router.post('/asignaAuditoria', [validaToken, validaDatos, validaSeguridad], asignaAuditoriaController);

module.exports = router;

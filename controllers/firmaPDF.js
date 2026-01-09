const { armaReturn } = require("../helpers/funciones");
const fs = require('fs');
const path = require('path');
const SignPdf = require('node-signpdf').default;
const { PDFDocument } = require('pdf-lib');
const { plainAddPlaceholder } = require('@signpdf/placeholder-plain');
// Ruta del certificado .p12
const p12Path = path.join(__dirname, '../certificadoRoble/testYerba.cert.p12');
const p12Buffer = fs.readFileSync(p12Path);
const p12Passphrase = 'Spinner1975!';


/**
 * Genera la firma de un PDF
 * @param {string} filePath - Ruta del archivo PDF a firmar
 * @returns {Promise<boolean>} - Retorna true si la firma fue exitosa, false en caso contrario
 */
const generaFirma = async (filePath) => {
    try {
         // Leer el archivo PDF
         const pdfBuffer = fs.readFileSync(filePath);

         // Antes de firmar el PDF, se debe leerlo y volver a guardarlo para solucionar porblema en tablas xref
         const pdf = await PDFDocument.load(pdfBuffer); // Se carga el PDF
         const myPdf = await pdf.save({useObjectStreams:false}); // Se guarda el PDF reparado
         const bufferPdf = Buffer.from(myPdf); // Se convierte a buffer
 
         // Luego de leer el archivo, se agrega un placeholder para la firma
         const pdfWithPlaceholder = plainAddPlaceholder({
             pdfBuffer: bufferPdf,
             reason: 'Integridad del documento',
             contactInfo: 'direcciondeinformatica@dgr.misiones.gov.ar',
             location: 'Posadas Misiones, Argentina',
             signatureLength: 12000, // Espacio suficiente para la firma
         });
 
         // Firmar el PDF con el certificado .p12
         const signedPdf = SignPdf.sign(pdfWithPlaceholder, p12Buffer, {
             passphrase: p12Passphrase,
         });
 
         // Sobrescribir el archivo original con el PDF firmado
         fs.writeFileSync(filePath, signedPdf);
         return true;
    } catch (error) {
        console.log(error);
        return false;
    }
}




const firmaPDF = async (req,res,next ) => {

    try {
        // Se espera recibir en el body un JSON con el campo filePath
        const { filePath } = req.body;
        if (!filePath) {
            res.status(400);
            let rtaReturn = await armaReturn(400, 'No se proporcionó el path del archivo', '')
            return res.json(rtaReturn)
        }
        // Verificar si el archivo existe
        if (!fs.existsSync(filePath)) {
            res.status(404);
            let rtaReturn = await armaReturn(400, 'El archivo no existe', '')
            return res.json(rtaReturn)
        }

        // Generar la firma
        const firmaPDF = await generaFirma(filePath);
        if (!firmaPDF) {
            res.status(500);
            let rtaReturn = await armaReturn(500, 'Error al firmar el PDF', '')
            return res.json(rtaReturn)
        }

        const rtaReturn = await armaReturn(200, 'ok', '');
        return res.json(rtaReturn);
    } catch (err) {
        console.error('Error al firmar el PDF:', err);
        res.status(500);
        let rtaReturn = await armaReturn(500, `Error al firmar el PDF, detalles: ${err.message}`, '')
        return res.json(rtaReturn)
    }
}

module.exports = { 
    firmaPDF,
    generaFirma
}

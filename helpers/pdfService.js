const fs = require('fs');
const path = require('path');
const PdfPrinter = require('pdfmake');



/**
 * Clase para manejar la generación de PDFs.
 */
class PdfService {
    static instance;
    constructor() {
        if (PdfService.instance) {
            return PdfService.instance;
        }

        this.fonts = {
            Roboto: {
                normal: path.join(__dirname, '..',  'fonts/RobotoFlex-Regular.ttf'),
                bold: path.join(__dirname, '..',  'fonts/RobotoCondensed-Bold.ttf'),
                italics: path.join(__dirname, '..',  'fonts/RobotoFlex-Regular.ttf'),
                bolditalics: path.join(__dirname, '..', 'fonts/RobotoCondensed-Bold.ttf'),
            }
        };

        this.printer = new PdfPrinter(this.fonts);
        PdfService.instance = this;
    }

    /**
    * Genera un PDF con pdfmake y lo guarda en una ruta específica.
    * @param {string} rutaDestino - Ruta completa donde guardar el PDF.
    * @param {object} datosParaPdf - Datos necesarios para generar el PDF.
    * @returns {Promise<string>} - Devuelve "ok" si se guardó correctamente.
    */
    async guardaPdf(rutaDestino, datosParaPdf) {
        // Verifica que se envien todos los campos necesarios para hacer el certificado
        if (!rutaDestino || !datosParaPdf) {
            throw new Error('Faltan datos para guardar el PDF');
        }
        // Guarda el PDF en la ruta destino
        return new Promise((resolve, reject) => {
            const pdfDoc = this.printer.createPdfKitDocument(datosParaPdf);
            const writeStream = fs.createWriteStream(rutaDestino);

            pdfDoc.pipe(writeStream);
            pdfDoc.end();

            writeStream.on('finish', () => {
                resolve(true);
            });

            writeStream.on('error', (err) => {
                console.log('error al guardaPdf: ', err);
                reject(err);
            });
        });
    }

}

module.exports = {
    pdfService: new PdfService(),
};



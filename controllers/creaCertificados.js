// Controller encargado de crear un certificado de un Produccion primaria
const { armaReturn, getCreadoEl, obtieneFechasFormateadas } = require("../helpers/funciones");
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { postColeccion, putColeccion, getColeccionKey } = require('../dataBase/coleccion');
const { generaFirma } = require('./firmaPDF');
const { contribuyenteCertificado } = require('./trazabilidadym');
const getFechaServer = require('../funciones/obtieneFechaServer').function;
const { eliminaCacheAColeccionesAfectadas, notificaAColeccionesAfectadas } = require("../helpers/operacionesAtomicas");
const { pdfService } = require('../helpers/pdfService');
const { v4: uuidv4 } = require('uuid');
const { ObjectId } = require("mongodb");
const { isAppClienteTest } = require("../funciones/determinaAppClienteTest");

const PathPublicoBase = `${process.env.BASE_PATH_PUBLICO_Y_PRIVADO}/publico`

const ASSETS_PATH_PDF = {
    LOGO_CETYM: path.join(PathPublicoBase, 'Cetym-logo.png'),
    LOGO_MISIONES: path.join(PathPublicoBase, 'provincia_logo.jpeg'),
    LOGO_MINISTERIO: path.join(PathPublicoBase, 'logo_ministerio.png'),
}

const ESTADO_INICIAL_COLECCIONES = 'A'

const ACCIONES = {
    PDF: 'pdf',
    DOCUMENTOS_USUARIO: 'documentosUsuario',
    PRODUCCION_PRIMARIA: 'produccionPrimaria',
    ATM: 'atm',
    CERTIFICADO_A: 'certificadoA',
    DOCUMENTOS_VIGENTES: 'documentosVigentes',
    LOCALIDAD: 'localidad',
    PROVINCIA:'provincia',
}

const TIPOS_CERTIFICADOS = {
    PP: 'PP',
    A: 'CA',
}

const ACCIONES_A_REALIZAR_PP = [ACCIONES.PDF, ACCIONES.DOCUMENTOS_USUARIO, ACCIONES.PRODUCCION_PRIMARIA]
const ACCIONES_A_REALIZAR_A = [ACCIONES.ATM, ACCIONES.PDF, ACCIONES.CERTIFICADO_A, ACCIONES.DOCUMENTOS_USUARIO, ACCIONES.PRODUCCION_PRIMARIA]


function formatearCuit(cuit) {
    const str = cuit.toString();
    if (str.length < 4) return cuit; // por si es demasiado corto
    const primerosDos = str.slice(0, 2);
    const ultimosUno = str.slice(-1);
    const delMedio = str.slice(2, -1);
    return `${primerosDos}-${delMedio}-${ultimosUno}`;
}

function getImageDataURL(localPath) {
    return 'data:image/png;base64,' + fs.readFileSync(localPath, 'base64');
}




/**
 * Genera la estructura del PDF para el certificado de Producción Primaria.
 * @param {object} datosParaPdf - Datos necesarios para generar el PDF.
 */
const generaEstructuraPdfPP = (datosParaPdf) => {
    const { razonSocial, dni, cuit, actividades, idCertificado, fechaValidez, fechaGeneracion } = datosParaPdf;
    if (!razonSocial || !dni || !cuit || !actividades || !idCertificado || !fechaValidez || !fechaGeneracion || actividades.length === 0) {
        throw new Error('Faltan datos para generar el PDF');
    }

    // Obtiene las claves de las actividades
    const keysActividades = Object.keys(actividades[0])

    // Prepara la actividades a mostrar en el PDF
    const tableActividades = {
        headerRows: 1, // Número de filas de encabezado
        widths: keysActividades.map((k) => { // Define el ancho de cada columna
            switch (k) {
                case 'descripcion': return '23%';
                case 'municipio': return '12%';
                case 'nomenclador': return '16%';
                case 'actividad': return '11%';
                case 'hectareas': return '12%';
                case 'partida': return '10%';
                case 'lote': return '6%';
                case 'seccion': return '10%';
                default: return 'auto';
            }
        }),
        body: [
            keysActividades.map(key => ({ text: key.toUpperCase(), style: 'tableHeader', noWrap: false, })), // Encabezado de la tabla
            ...actividades.map(actividad => keysActividades.map(key => ({ // Cuerpo de la tabla
                text: actividad[key],
                style: 'tableBody',
                noWrap: false,
                margin: [0, 2, 0, 2]
            })))
        ]
    };


    const docDefinition = {
        pageSize: 'A4',
        pageMargins: [40, 50, 40, 60],
        background: (_currentPage, pageSize) => ({
            image: getImageDataURL(ASSETS_PATH_PDF.LOGO_CETYM),
            width: 300,
            opacity: 0.1,
            absolutePosition: { x: (pageSize.width - 300) / 2, y: (pageSize.height - 300) / 2 }
        }),
        content: [
            {
                columns: [
                    { image: getImageDataURL(ASSETS_PATH_PDF.LOGO_MINISTERIO), width: 150, alignment: 'center' },
                    { image: getImageDataURL(ASSETS_PATH_PDF.LOGO_CETYM), width: 150, alignment: 'center', margin: [0, 10, 0, 0] },
                    {
                        stack: [
                            { text: `Certificado: ${idCertificado}`, alignment: 'right', fontSize: 9 },
                            { text: `Fecha Generación: ${fechaGeneracion}`, alignment: 'right', fontSize: 9 }
                        ]
                    }
                ]
            },
            {
                text: 'Certificado de Ejercicio de Actividades de Producción Primaria',
                style: 'documentTitle',
                alignment: 'center',
                margin: [0, 30, 0, 20]
            },
            {
                stack: [
                    {
                        text: [

                            'La plataforma: ', { text: 'CeTYM - Centro de transacción de Yerba Mate Producción Primaria e Industrial', bold: true, },
                            ' certifica que:'
                        ],
                        margin: [0, 0, 0, 10],
                        fontSize: 11
                    },
                    {
                        table: {
                            widths: ['auto', '*'],
                            body: [
                                [{ text: 'Razón Social:', bold: true, fontSize: 11 }, { text: razonSocial, fontSize: 11 }],
                                [{ text: 'DNI / Pasaporte:', bold: true, fontSize: 11 }, { text: dni, fontSize: 11 }],
                                [{ text: 'CUIT:', bold: true, fontSize: 11 }, { text: cuit, fontSize: 11 }],
                            ],

                        },
                        layout: 'noBorders',
                        margin: [0, 0, 0, 10]
                    },
                    { text: 'Desarrolla las siguientes actividades:', bold: true, margin: [0, 5, 0, 10], fontSize: 11 },
                    {
                        table: tableActividades,
                        layout: {
                            fillColor: (rowIndex) => (rowIndex % 2 === 0) ? '#F5F5F5' : null,
                            hLineColor: () => '#CCCCCC',
                            vLineWidth: () => 0,
                            hLineWidth: () => 0.5,
                        }
                    }
                ],
                margin: [0, 10, 0, 20]
            },
            {
                text: `Validez del certificado hasta: ${fechaValidez.toLocaleDateString('es-ES', { year: 'numeric', month: 'long', day: 'numeric' })}`,
                alignment: 'right',
                italics: true,
                fontSize: 11,
            }
        ],
        styles: {
            documentTitle: {
                fontSize: 16,
                bold: true,
                decoration: 'underline'
            },
            tableHeader: {
                fontSize: 9,
                bold: true,
                fillColor: '#88BF54',
                color: 'white',
                alignment: 'center',
                noWrap: false,
                margin: [0, 4, 0, 4]
            },
            tableBody: {
                fontSize: 9,
                alignment: 'center',
                noWrap: false,

            }
        }
    };

    return docDefinition;
}

/**
 * Genera la estructura del PDF para el certificado A
 * @param {object} datosParaPdf - Datos necesarios para generar el PDF.
 */
const generaEstructuraPdfA = (datosParaPdf) => {
    const { razonSocial, cuit, actividades, nui, fechaGeneracion, fechaValidez } = datosParaPdf;

    if (!razonSocial || !cuit || !actividades || !nui || !fechaGeneracion || actividades.length === 0 || !fechaValidez) {
        throw new Error('Faltan datos para generar el PDF');
    }

    // las actividades son un array de objetos, cada objeto tiene las propiedades nomenclador, codigo, actividad y principal
    // Pueden existir act repetidas por codigo, debo crear un nuevo array con las actividades sin repeticiones
    const actividadesUnificadas = actividades.reduce((acc, actividad) => {
        const existe = acc.find(a => a.codigo === actividad.codigo); // Analiza si existe una actividad con el mismo codigo en el array acumulado
        // Si no existe, la agrega al array acumulado
        if (!existe) {
            acc.push({
                nomenclador: actividad.nomenclador,
                codigo: actividad.codigo,
                actividad: actividad.actividad,
                principal: actividad.principal
            });
        }
        return acc; // devuelve el array acumulado
    }, []);

    // Obtiene las claves de las actividades
    const keysActividades = Object.keys(actividadesUnificadas[0])

    // Prepara la actividades a mostrar en el PDF
    const tableActividades = {
        headerRows: 1, // Número de filas de encabezado
        widths: keysActividades.map((k) => { // Define el ancho de cada columna
            switch (k) {
                case 'nomenclador': return '18.33%';
                case 'codigo': return '18.33%';
                case 'actividad': return '45%';
                case 'principal': return '18.33%';
                default: return 'auto';
            }
        }),
        body: [
            keysActividades.map(key => ({ text: key.toUpperCase(), style: 'tableHeader', noWrap: false, })), // Encabezado de la tabla
            ...actividadesUnificadas.map(actividad => keysActividades.map(key => ({ // Cuerpo de la tabla
                text: actividad[key],
                style: 'tableBody',
                noWrap: false,
                margin: [0, 2, 0, 2]
            })))
        ]
    };


    const docDefinition = {
        pageSize: 'A4',
        pageMargins: [40, 60, 40, 60],
        content: [
            {
                columns: [
                    {
                        width: 'auto',
                        stack: [
                            {
                                image: getImageDataURL(ASSETS_PATH_PDF.LOGO_MISIONES), // logo
                                width: 60,
                                height: 60,
                                alignment: 'center', // centro dentro del stack
                                margin: [0, 0, 0, 5]
                            },
                            {
                                text: 'Dirección General de Rentas\nProvincia de Misiones',
                                style: 'headerLeft',
                                alignment: 'center' // centro dentro del stack
                            },
                        ],

                    },
                    {
                        width: '*', // espacio vacío para empujar a la derecha
                        text: ''
                    },
                    {
                        width: 'auto',
                        stack: [
                            {
                                text: `NUI: ${nui}`,
                                style: 'nui',
                                alignment: 'right',
                                margin: [0, 0, 0, 10]
                            },
                            {
                                table: {
                                    widths: ['auto', '*'],
                                    body: [
                                        ['Usuario Proc:', 'CeTYM'],
                                        ['Fecha emisión:', `${fechaGeneracion}`],
                                    ]
                                },
                                layout: 'noBorders',
                                fontSize: 9,
                                margin: [0, 0, 0, 0]
                            }
                        ]
                    }
                ],
                margin: [0, 0, 0, 15]
            },

            {
                text: 'Certificado Definitivo Tipo "A" N°: 9992267 de Exención del Impuesto sobre los\nIngresos Brutos Actividades de Producción Primaria',
                style: 'title',
                alignment: 'center',
                margin: [0, 0, 0, 20]
            },
            {
                text: `CERTIFICO en mi carácter de funcionario de la Dirección General de Rentas de la Provincia de Misiones que ${razonSocial} C.U.I.T. N°: ${formatearCuit(cuit)}, de acuerdo con lo establecido por el Artículo N° 157 inc. k del Código Fiscal de la Provincia de Misiones reviste el carácter de contribuyente exento del Impuesto sobre los Ingresos Brutos por la/s Actividad/des de Producción Primaria:`,
                style: 'body',
                margin: [0, 0, 0, 15]
            },
            {
                text: 'Actividades:',
                style: 'body',
                margin: [0, 0, 0, 5]
            },
            {
                table: tableActividades,
                layout: {
                    hLineWidth: function (i, node) {
                        return 0.5;
                    },
                    vLineWidth: function (i, node) {
                        return 0.5;
                    },
                    hLineColor: function (i, node) {
                        return '#000000';
                    },
                    paddingLeft: function (i, node) { return 5; },
                    paddingRight: function (i, node) { return 5; },
                    paddingTop: function (i, node) { return 5; },
                    paddingBottom: function (i, node) { return 5; }
                },
                fontSize: 9,
                margin: [0, 0, 0, 20]
            },
            {
                text: 'Sin que ello implique inhibición de las facultades otorgadas a esta Dirección por el artículo 17 de la Ley XXII N° 35 Código Fiscal Provincial.',
                style: 'bodySmall',
                margin: [0, 0, 0, 10]
            },
            {
                text: 'ESTA EXENCIÓN ALCANZA SOLAMENTE A LOS INGRESOS OBTENIDOS POR EL PRODUCTOR PRIMARIO EN LA PRIMER VENTA QUE REALICE DE LOS BIENES OBTENIDOS POR EL EJERCICIO DE LA/AS ACTIVIDADES MENCIONADA/S.',
                style: 'bodySmall',
                bold: true,
                margin: [0, 0, 0, 10]
            },
            // {
            //     text: `La presente constancia tendrá validez por el término de un (1) año contado a partir de la fecha de su emisión, venciendo el ${fechaValidez.toLocaleDateString('es-ES', { year: 'numeric', month: 'long', day: 'numeric' })}.`,
            //     style: 'bodySmall',
            //     bold: true,
            //     margin: [0, 0, 0, 10]
            // },
            {
                text: 'Certificado de Actividades de Producción Primaria Otorgado por el Ministerio del Agro: N° 9934537',
                style: 'bodySmall',
                margin: [0, 0, 0, 10]
            },
            // {
            //     columns: [
            //         {
            //             width: '*', // columna vacía a la izquierda
            //             text: ''
            //         },
            //         {
            //             width: 'auto', // columna de la firma
            //             stack: [
            //                 {
            //                     image: 'firma.png', // firma en base64 o ruta correcta
            //                     width: 100,
            //                     alignment: 'center',
            //                     margin: [0, 0, 0, 5]
            //                 },
            //                 {
            //                     canvas: [
            //                         {
            //                             type: 'line',
            //                             x1: 0, y1: 0,
            //                             x2: 150, y2: 0,
            //                             lineWidth: 0.5,
            //                             dash: { length: 1.5 } // línea punteada
            //                         }
            //                     ],
            //                     alignment: 'center',
            //                     margin: [0, 5, 0, 5]
            //                 },
            //                 {
            //                     text: 'Cr. Rodrigo M. Vivar\nDirector Provincial de Rentas de la\nProvincia de Misiones.',
            //                     style: 'signature',
            //                     alignment: 'center',
            //                     margin: [0, 5, 0, 0]
            //                 }
            //             ]
            //         }
            //     ],
            //     margin: [0, 40, 0, 0] // separo del contenido anterior
            // }
        ],
        styles: {
            headerLeft: {
                fontSize: 8,
                bold: true,
                alignment: 'left',

                margin: [5, 5, 0, 5]

            },
            nui: {
                fontSize: 10,
                bold: true,
                alignment: 'right',
                margin: [0, 5, 0, 5]
            },
            title: {
                fontSize: 13,
                bold: true
            },
            body: {
                fontSize: 10,
                lineHeight: 1.2
            },
            bodySmall: {
                fontSize: 9,
                lineHeight: 1.1
            },
            signature: {
                fontSize: 10,
                italics: true
            },
            tableHeader: {
                bold: false, fillColor: '#D9D9D9', margin: [1, 1, 1, 1]
            },
        }
    };

    return docDefinition;
}


const administraDocumentosVigentes = async ({ idUsuario, datosDocumento, tipo, body, urlMongo, coleccion, idColeccionRelacionada, idPartidaInmobiliaria }) => {
    try {
        const datosDeOperacionesRealizadas = [] // Array para almacenar los datos de las operaciones realizadas

        // Primero creamos la consulta para obtener los documentos vigentes
        const consultaBase = { "data.idUsuario": idUsuario, "data.tipoDocumento": tipo }

        // Si el tipo es PP se crea el hash con la coleccion y el id Server, de lo contrario se deja vacio
        const hashBody = tipo == TIPOS_CERTIFICADOS.PP ? `${datosDocumento.data.origen.coleccion}${idPartidaInmobiliaria}` : ``
        const hash = crypto.createHash('sha256').update(hashBody).digest('hex');

        // Si es de tipo PP agregamos el hash a la consulta
        if (tipo == TIPOS_CERTIFICADOS.PP) {
            // Se agrega el hash a la consulta
            consultaBase['data.identificadorHash'] = hash
        }

        // Buscamos en mongo
        let dataMongo = await getColeccionKey(JSON.stringify(consultaBase), ACCIONES.DOCUMENTOS_VIGENTES, null, null, null, null, null, null, urlMongo);
        // Si ocurre un error salimos
        if (!dataMongo || (dataMongo && typeof dataMongo[0] == 'string' && dataMongo[0] == 'error')) {
            return {
                ok: false,
                data: null,
                msj: `Error al obtener documentos vigentes`,
            }
        }


        const creadoEl = await getCreadoEl()
        let rta = null


        // Creamos la fecha de alta del documento vigente
        const fechaAlta = await getFechaServer();
        if (fechaAlta.error) {
            return {
                ok: false,
                data: null,
                msj: `Error al obtener la fecha de alta`,
            }
        }

        // Si no existe el registro, lo creamos
        if (dataMongo.length == 0) {


            // Creamos el objeto a guardar
            const objetoADocumentoVigente = {
                idUsuario,
                identificadorHash: hash,
                tipoDocumento: tipo, // PP o A
                coleccion: coleccion, // coleccion, certificado A o Produccion
                idRegistroRelacion: idColeccionRelacionada, // id del documento Produccion Primaria o certificado A
                idDocumentoUsuario: datosDocumento._id.toString(),
                url: datosDocumento.data.urlAdjunto,
                fechaAlta: fechaAlta.valor
            }

            // Guardamos el documento en mongo
            rta = await postColeccion(ACCIONES.DOCUMENTOS_VIGENTES, objetoADocumentoVigente, creadoEl, ESTADO_INICIAL_COLECCIONES, urlMongo, body.sesionLog, body.bodyOriginal, body.frontendVersion);
            if (!rta || !rta[0]._id) {
                return {
                    ok: false,
                    data: null,
                    msj: `Error al crear documento vigente`,
                }
            }

            datosDeOperacionesRealizadas.push({ coleccion: ACCIONES.DOCUMENTOS_VIGENTES, operacion: 'POST', id: rta[0]._id, rtaOperacion: rta })

            return {
                ok: true,
                data: { datosDeOperacionesRealizadas },
                msj: `ok`,
            }
        }

        // Si existe el registro, lo actualizamos
        const idRegistroDocumentoVigente = dataMongo[0]._id.toString()
        const dataUpdate = {
            'data.identificadorHash': hash,
            'data.idRegistroRelacion': idColeccionRelacionada,
            'data.idDocumentoUsuario': datosDocumento._id.toString(),
            'data.url': datosDocumento.data.urlAdjunto,
            'data.fechaAlta': fechaAlta.valor,
        }
        rta = await putColeccion(ACCIONES.DOCUMENTOS_VIGENTES, idRegistroDocumentoVigente, null, { data: dataUpdate }, creadoEl, urlMongo, body.sesionLog, body.bodyOriginal, body.frontendVersion);
        if (rta && rta.error) {
            return {
                ok: false,
                data: null,
                msj: `Error al modificar documento vigente`,
            }
        }
        datosDeOperacionesRealizadas.push({
            coleccion: ACCIONES.DOCUMENTOS_VIGENTES,
            operacion: 'PUT',
            id: idRegistroDocumentoVigente,
            rtaOperacion: rta.data
        })

        return {
            ok: true,
            data: { datosDeOperacionesRealizadas },
            msj: `ok`,
        }

    } catch (error) {
        console.log("error al administrar documentos vigentes: ", error);
        return {
            ok: false,
            mensaje: 'Error al administrar los documentos vigentes',
            data: error
        }
    }
}


const generaPdfCertificado = async (tipoCertificado, datosParaPdf, rutaDestino) => {
    try {
        // Genera la estructura del PDF de PP
        let docDefinition = null

        switch (tipoCertificado) {
            case TIPOS_CERTIFICADOS.PP:
                docDefinition = generaEstructuraPdfPP(datosParaPdf);
                break;
            case TIPOS_CERTIFICADOS.A:
                docDefinition = generaEstructuraPdfA(datosParaPdf);
                break;
        }

        // Verifica que se haya generado la estructura del PDF
        if (!docDefinition) {
            throw new Error('No se pudo generar la estructura del PDF');
        }

        // Genera el PDF
        await pdfService.guardaPdf(rutaDestino, docDefinition);


        const rtaFirmaPdf = await generaFirma(rutaDestino)


        return {
            ok: rtaFirmaPdf,
            data: {
                rutaDestino
            }
        }
    } catch (error) {
        console.log("error al generar el PDF: ", error);
        return {
            ok: false,
            mensaje: 'Error al generar el PDF',
            data: error
        }

    }
}



const creaCertificadoPP = async (req, res) => {
    try {
        const { pdf, documentosUsuario, idPartidaInmobiliaria, nombreCertificado } = req.body

        // Verifica que se envien todos los campos necesarios para hacer el certificado
        if (!pdf || !documentosUsuario || !documentosUsuario.origen || !documentosUsuario.origen.idServer || !idPartidaInmobiliaria || !nombreCertificado) {
            res.status(400)
            return res.json(await armaReturn(400, 'faltan datos para realizar la accion.', ''))
        }

        const datosDeOperacionesRealizadas = []
        const { _id: idUsuario, urlMongo } = req.body.sesionToken // Obtiene el id del usuario y la url mongo del token

        // Obtiene fechas necesarias para el PDF
        const { fechaCorta, diaMesAnio, fechaValidez: FechaDeExpiracionCertificado } = obtieneFechasFormateadas()

        // Genera objeto con data para el PDF
        const datosParaPdf = {
            ...pdf,
            fechaGeneracion: fechaCorta,
            idCertificado: documentosUsuario.origen.idServer,
            fechaValidez: FechaDeExpiracionCertificado,
            idUsuario
        }


        const nombrePdf = `Certificado${idUsuario}PP${uuidv4()}.pdf`


        const rutaDestinoPdf = path.join(PathPublicoBase, `${nombrePdf}`)


        // Objeto con datos para almacenar en la coleccion de documentos de usuario
        const datosDocumentosUsuario = {
            ...documentosUsuario,
            idUsuario,
            urlAdjunto: JSON.stringify({ [`${nombreCertificado}.pdf`]: `${process.env.URL_SERVER_API}/publico/${nombrePdf}` }),
        }


        let registroDocumentoUsuario = null // Variable para almacenar el registro del documento de usuario
        const creadoEl = await getCreadoEl()
        for (let i = 0; i < ACCIONES_A_REALIZAR_PP.length; i++) {
            const accionARealizar = ACCIONES_A_REALIZAR_PP[i];
            let rta;
            switch (accionARealizar) {
                case ACCIONES.PDF:
                    // Se llama a la creacion de pdf
                    const rtaPdf = await generaPdfCertificado(TIPOS_CERTIFICADOS.PP, datosParaPdf, rutaDestinoPdf)
                    if (!rtaPdf.ok) {
                        res.status(500)
                        return res.json(await armaReturn(500, 'error al generar el PDF', rtaPdf.data))
                    }
                    break;
                case ACCIONES.DOCUMENTOS_USUARIO:
                    // Crea el documento de usuario
                    rta = await postColeccion(ACCIONES.DOCUMENTOS_USUARIO, datosDocumentosUsuario, creadoEl, ESTADO_INICIAL_COLECCIONES, urlMongo, req.body.sesionLog, req.body.bodyOriginal, req.body.frontendVersion);
                    if (!rta || !rta[0]._id) {
                        res.status(500)
                        return res.json(await armaReturn(500, `error al crear registro en ${ACCIONES.DOCUMENTOS_USUARIO}`, ''))
                    }
                    registroDocumentoUsuario = rta
                    datosDeOperacionesRealizadas.push({ coleccion: ACCIONES.DOCUMENTOS_USUARIO, operacion: 'POST', id: rta[0]._id, rtaOperacion: rta })

                    break;
                case ACCIONES.PRODUCCION_PRIMARIA:
                    // Actualiza el registro de produccion primaria
                    const idRegistroProduccionPrimaria = datosDocumentosUsuario.origen.idServer
                    const dataUpdate = {
                        'data.fechaVencimiento': FechaDeExpiracionCertificado,
                        'estado': 'A',
                    }
                    rta = await putColeccion(ACCIONES.PRODUCCION_PRIMARIA, idRegistroProduccionPrimaria, null, { data: dataUpdate }, creadoEl, urlMongo, req.body.sesionLog, req.body.bodyOriginal, req.body.frontendVersion);
                    if (rta && rta.error) {
                        res.status(500)
                        return res.json(await armaReturn(500, `error al crear registro en ${ACCIONES.PRODUCCION_PRIMARIA}`, ''))
                    }
                    datosDeOperacionesRealizadas.push({
                        coleccion: ACCIONES.PRODUCCION_PRIMARIA,
                        operacion: 'PUT',
                        id: idRegistroProduccionPrimaria,
                        rtaOperacion: rta.data
                    })
                    break;
                default:
                    break;
            }

        }

        // Al finalizar crea el documento vigente
        const rtaDocumentoVigente = await administraDocumentosVigentes(
            {
                tipo: TIPOS_CERTIFICADOS.PP,
                coleccion: ACCIONES.PRODUCCION_PRIMARIA,
                idColeccionRelacionada: datosDocumentosUsuario.origen.idServer,
                datosDocumento: registroDocumentoUsuario[0],
                idPartidaInmobiliaria, // este id se usara para crear el hash
                idUsuario,
                body: req.body,
                urlMongo
            }
        )
        if (!rtaDocumentoVigente.ok) {
            res.status(500)
            return res.json(await armaReturn(500, `error al crear registro en ${ACCIONES.DOCUMENTOS_VIGENTES}`, ''))
        }
        // De lo contrario, agrega la operacion a los datos de operaciones realizadas
        datosDeOperacionesRealizadas.push(...rtaDocumentoVigente.data.datosDeOperacionesRealizadas)

        // Elimina la cache de las colecciones afectadas
        eliminaCacheAColeccionesAfectadas({ operaciones: datosDeOperacionesRealizadas })

        // Notifica por socket a las colecciones afectadas
        notificaAColeccionesAfectadas({ operaciones: datosDeOperacionesRealizadas, urlMongo })


        // Devuelve la respuesta con el registro creado
        res.status(200)
        return res.json(await armaReturn(200, 'ok', registroDocumentoUsuario))



    } catch (error) {
        console.log(error);
        res.status(500)
        return res.json(await armaReturn(500, 'error interno en el servidor', ''))
    }
}



/**
 * Valida los datos del certificado A verificando que las actividades de producción primaria
 * pertenezcan a localidades de la provincia de Misiones
 * @param {Object} datos - Objeto que contiene las actividades a validar
 * @param {Array} datos.actividades - Array de actividades con idProduccionPrimaria
 * @param {string} urlMongo - URL de conexión a MongoDB
 * @returns {Promise<Object>} Resultado de la validación con ok, mensaje y data
 */
const validaDatosCertificadoA = async (datos, urlMongo) => {
    try {
        // Validación de entrada
        if (!datos || typeof datos !== 'object') {
            return {
                ok: false,
                mensaje: 'Los datos proporcionados no son válidos',
                data: null
            };
        }

        const { actividades } = datos;

        if (!Array.isArray(actividades) || actividades.length === 0) {
            return {
                ok: false,
                mensaje: 'Debe proporcionar al menos una actividad de Producción Primaria',
                data: null
            };
        }

        // Validar que todas las actividades tengan idProduccionPrimaria válido
        const actividadesValidas = actividades.filter(actividad => 
            actividad && 
            actividad.idProduccionPrimaria && 
            ObjectId.isValid(actividad.idProduccionPrimaria)
        );

        if (actividadesValidas.length !== actividades.length) {
            return {
                ok: false,
                mensaje: 'Todas las actividades deben tener un ID de Producción Primaria válido',
                data: null
            };
        }

        // Crear array de ObjectIds únicos para evitar duplicados
        const produccionesPrimariasIds = [...new Set(
            actividadesValidas.map(actividad => new ObjectId(actividad.idProduccionPrimaria))
        )];

        // Configurar consulta y lookup para producciones primarias
        const consultaProduccionesPrimarias = {
            _id: { $in: produccionesPrimariasIds }
        };
        
        const lookupPartidaInmobiliaria = [{
            from: "partidaInmobiliaria",
            localField: "data.idPartidaInmobiliaria",
            foreignField: "_id",
            as: "partidaInmobiliaria"
        }];
        
        // Obtener producciones primarias con datos de partida inmobiliaria
        const produccionesPrimarias = await getColeccionKey(
            JSON.stringify(consultaProduccionesPrimarias),
            ACCIONES.PRODUCCION_PRIMARIA,
            null, null, null,
            JSON.stringify(lookupPartidaInmobiliaria),
            null, null,
            urlMongo
        );

        // Validar respuesta de producciones primarias
        if (!produccionesPrimarias || 
            (Array.isArray(produccionesPrimarias) && produccionesPrimarias.length > 0 && 
             typeof produccionesPrimarias[0] === 'string' && produccionesPrimarias[0] === 'error')) {
            return {
                ok: false,
                mensaje: 'Error al obtener las producciones primarias de la base de datos',
                data: null
            };
        }

        // Remover el último elemento si es el total (patrón de la aplicación)
        const produccionesPrimariasData = Array.isArray(produccionesPrimarias) && produccionesPrimarias.length > 0 
            ? produccionesPrimarias.slice(0, -1) 
            : [];

        if (produccionesPrimariasData.length === 0) {
            return {
                ok: false,
                mensaje: 'No se encontraron producciones primarias válidas para las actividades seleccionadas',
                data: null
            };
        }

        // Validar que todas las producciones primarias tengan partida inmobiliaria
        const produccionesSinPartida = produccionesPrimariasData.filter(pp => 
            !pp.partidaInmobiliaria || 
            !Array.isArray(pp.partidaInmobiliaria) || 
            pp.partidaInmobiliaria.length === 0 ||
            !pp.partidaInmobiliaria[0].data ||
            !pp.partidaInmobiliaria[0].data.idLocalidad
        );

        if (produccionesSinPartida.length > 0) {
            return {
                ok: false,
                mensaje: 'Algunas producciones primarias no tienen información completa de partida inmobiliaria',
                data: null
            };
        }

        // Extraer IDs únicos de localidades
        const localidadesIds = [...new Set(
            produccionesPrimariasData
                .map(pp => new ObjectId(pp.partidaInmobiliaria[0].data.idLocalidad))
                .filter(id => ObjectId.isValid(id))
        )];

        if (localidadesIds.length === 0) {
            return {
                ok: false,
                mensaje: 'No se encontraron localidades válidas en las producciones primarias',
                data: null
            };
        }

        // Configurar consulta y lookup para localidades
        const consultaLocalidades = {
            _id: { $in: localidadesIds }
        };

        const lookupDepartamento = [{
            from: "departamento",
            localField: "data.idDepartamento",
            foreignField: "_id",
            as: "departamento"
        }];

        // Obtener localidades con datos de departamento
        const localidades = await getColeccionKey(
            JSON.stringify(consultaLocalidades),
            ACCIONES.LOCALIDAD,
            null, null, null,
            JSON.stringify(lookupDepartamento),
            null, null,
            urlMongo
        );

        // Validar respuesta de localidades
        if (!localidades || 
            (Array.isArray(localidades) && localidades.length > 0 && 
             typeof localidades[0] === 'string' && localidades[0] === 'error')) {
            return {
                ok: false,
                mensaje: 'Error al obtener las localidades de la base de datos',
                data: null
            };
        }

        // Remover el último elemento si es el total
        const localidadesData = Array.isArray(localidades) && localidades.length > 0 
            ? localidades.slice(0, -1) 
            : [];

        if (localidadesData.length === 0) {
            return {
                ok: false,
                mensaje: 'No se encontraron localidades válidas para las producciones primarias seleccionadas',
                data: null
            };
        }

        // Obtener ID de la provincia de Misiones
        const consultaProvincia = {
            'data.descripcionProvincia': "MISIONES"
        };

        const provinciaMisiones = await getColeccionKey(
            JSON.stringify(consultaProvincia),
            ACCIONES.PROVINCIA,
            null, null, null, null, null, null,
            urlMongo
        );

        // Validar respuesta de provincia
        if (!provinciaMisiones || 
            (Array.isArray(provinciaMisiones) && provinciaMisiones.length > 0 && 
             typeof provinciaMisiones[0] === 'string' && provinciaMisiones[0] === 'error')) {
            return {
                ok: false,
                mensaje: 'Error al obtener la información de la provincia de Misiones',
                data: null
            };
        }

        if (!Array.isArray(provinciaMisiones) || provinciaMisiones.length === 0) {
            return {
                ok: false,
                mensaje: 'No se encontró la provincia de Misiones en la base de datos',
                data: null
            };
        }

        const idMisiones = provinciaMisiones[0]._id.toString();

        // Validar que todas las localidades pertenezcan a departamentos de Misiones
        const localidadesInvalidas = localidadesData.filter(localidad => {
            return !localidad.departamento ||
                   !Array.isArray(localidad.departamento) ||
                   localidad.departamento.length === 0 ||
                   !localidad.departamento[0].data ||
                   !localidad.departamento[0].data.idProvincia ||
                   localidad.departamento[0].data.idProvincia.toString() !== idMisiones;
        });

        if (localidadesInvalidas.length > 0) {
            return {
                ok: false,
                mensaje: 'Todas las partidas deben pertenecer a localidades de la provincia de Misiones',
                data: {
                    localidadesInvalidas: localidadesInvalidas.length,
                    totalLocalidades: localidadesData.length
                }
            };
        }

        return {
            ok: true,
            mensaje: 'Datos validados correctamente',
            data: {
                produccionesPrimariasValidadas: produccionesPrimariasData.length,
                localidadesValidadas: localidadesData.length
            }
        };

    } catch (error) {
        console.error('Error al validar los datos del certificado A:', error);
        
        return {
            ok: false,
            mensaje: 'Error interno al validar los datos del certificado A',
            data: { error: error.message }
        };
    }
};



const creaCertificadoA = async (req, res) => {
    try {
        let { pdf, certificadoA, documentosUsuario, atm, nombreCertificado } = req.body

        // Verifica que se envien todos los campos necesarios para hacer el certificado
        if (!pdf || !documentosUsuario || !documentosUsuario.origen || !certificadoA || certificadoA.length === 0 || !atm || !nombreCertificado) {
            res.status(400)
            return res.json(await armaReturn(400, 'faltan datos para realizar la accion.', ''))
        }

        const datosDeOperacionesRealizadas = []

        const { _id: idUsuario, urlMongo } = req.body.sesionToken // Obtiene el id del usuario y la url mongo del token

        // Obtiene fechas necesarias para el PDF
        const { fechaCorta, diaMesAnio, fechaValidez: FechaDeExpiracionCertificado } = obtieneFechasFormateadas()

        // Genera objeto con data para el PDF
        const datosParaPdf = {
            ...pdf,
            fechaGeneracion: fechaCorta,
            fechaValidez: FechaDeExpiracionCertificado,
        }

        const validacionResultado = await validaDatosCertificadoA(pdf, urlMongo);
        console.log("validacionResultado: ", validacionResultado);
        
        if (!validacionResultado.ok) {
            res.status(400);
            return res.json(await armaReturn(400, validacionResultado.mensaje, ''));
        }
        const nombrePdf = `Certificado${idUsuario}A${uuidv4()}.pdf`


        const rutaDestinoPdf = path.join(PathPublicoBase, `${nombrePdf}`)

        // Objeto con datos para almacenar en la coleccion de documentos de usuario
        const datosDocumentosUsuario = {
            ...documentosUsuario,
            idUsuario,
            urlAdjunto: JSON.stringify({ [`${nombreCertificado}.pdf`]: `${process.env.URL_SERVER_API}/publico/${nombrePdf}` }),
        }


        let registroDocumentoUsuario = null // Variable para almacenar el registro del documento de usuario
        const creadoEl = await getCreadoEl()
        for (let i = 0; i < ACCIONES_A_REALIZAR_A.length; i++) {
            const accionARealizar = ACCIONES_A_REALIZAR_A[i];
            let rta;
            switch (accionARealizar) {
                case ACCIONES.ATM:
                    // Antes de enviar los datos remplazamos la delegacion enviada por la de Posadas
                    atm.codDelegacion = '00'
                    atm.delegado = 'POSADAS - Casa Central'

                    // TODO ATM - Aqui llamar al metodo y dar un datosParaPdf.nui = uuid random. Tengo el req completo
                    const isAppTest = isAppClienteTest({
                        appClienteId: req.body.sesionLog.idAppCliente,
                    })
                    if (isAppTest) {
                        datosParaPdf.nui = uuidv4()
                        break;
                    }

                    // Enviamos el esquema a ATM
                    let rtaCertificado = await contribuyenteCertificado(atm)
                    req.body.yerbaLog = Array.isArray(req.body.yerbaLog) ? req.body.yerbaLog : [];
                    req.body.yerbaLog.push({
                        metodoLlamado: 'contribuyenteCertificado',
                        bodySend: atm,
                        bodyResponse: rtaCertificado,
                    });

                    // Funcion encargada de verificar si hubo un error relacionado con los códigos de actividad
                    const isMensajeErrorActividades = (mensaje) => {
                        return mensaje.includes('No se puede continuar con la solicitud porque la actividad de Producción Primaria se encuentra asociado a un certificado de exención o porque el contribuyente no posee la actividad de Producción Primaria asignada – Actividad(es)') ||
                            mensaje.includes('No puede continuar con la solicitud porque la actividad de Producción Primaria se encuentra asociada a un Certificado de Exención o porque el contribuyente no posee la actividad de Producción Primaria asignada. - Actividad(es)');
                    }

                    // Si llegamos a tener algun error relacionado con los códigos de actividad, corregimos los códigos y reintentamos la llamada
                    if (!rtaCertificado.ok && rtaCertificado.error && rtaCertificado.error.message && isMensajeErrorActividades(rtaCertificado.error.message)) {

                        // Carga a las actividades de ATM los códigos corregidos
                        atm.actividades = atm.actividades.map(item => {
                            return {
                                ...item,
                                codActividad: item.codActividad.length == 5 ? `0${item.codActividad}` : item.codActividad
                            }
                        })

                        // Reintenta la llamada con los códigos corregidos
                        rtaCertificado = await contribuyenteCertificado(atm)
                        req.body.yerbaLog.push({
                            metodoLlamado: 'contribuyenteCertificado (reintento con códigos corregidos)',
                            bodySend: atm,
                            bodyResponse: rtaCertificado,
                        });
                    }

                    // Verifica si la respuesta es correcta
                    if (!rtaCertificado.ok || !rtaCertificado.data || !rtaCertificado.data.data || !rtaCertificado.data.data.nuiCertA) {
                        res.status(500)
                        return res.json(await armaReturn(500, 'Error al generar Certificado A (ATM)', rtaCertificado))
                    }

                    datosParaPdf.nui = rtaCertificado.data.data.nuiCertA
                    break;
                case ACCIONES.PDF:
                    // Se llama a la creacion de pdf
                    const rtaPdf = await generaPdfCertificado(TIPOS_CERTIFICADOS.A, datosParaPdf, rutaDestinoPdf)
                    if (!rtaPdf.ok) {
                        res.status(500)
                        return res.json(await armaReturn(500, 'error al generar el PDF', rtaPdf.data))
                    }
                    break;
                case ACCIONES.CERTIFICADO_A:
                    const datosCertificadoA = {
                        idUsuario: idUsuario,
                        actividades: certificadoA.map((a) => {
                            return {
                                id: uuidv4(),
                                idActividadVinculadaATM: a,
                                estado: 'A',
                            }
                        }),
                        NUI: datosParaPdf.nui,
                    }
                    rta = await postColeccion(ACCIONES.CERTIFICADO_A, datosCertificadoA, creadoEl, ESTADO_INICIAL_COLECCIONES, urlMongo, req.body.sesionLog, req.body.bodyOriginal, req.body.frontendVersion);
                    if (!rta || !rta[0]._id) {
                        res.status(500)
                        return res.json(await armaReturn(500, `error al crear registro en ${ACCIONES.DOCUMENTOS_USUARIO}`, ''))
                    }
                    datosDeOperacionesRealizadas.push({ coleccion: ACCIONES.CERTIFICADO_A, operacion: 'POST', id: rta[0]._id, rtaOperacion: rta })

                    datosDocumentosUsuario.origen.idServer = rta[0]._id.toString()
                    break;
                case ACCIONES.DOCUMENTOS_USUARIO:
                    // Crea el documento de usuario
                    rta = await postColeccion(ACCIONES.DOCUMENTOS_USUARIO, datosDocumentosUsuario, creadoEl, ESTADO_INICIAL_COLECCIONES, urlMongo, req.body.sesionLog, req.body.bodyOriginal, req.body.frontendVersion);
                    if (!rta || !rta[0]._id) {
                        res.status(500)
                        return res.json(await armaReturn(500, `error al crear registro en ${ACCIONES.DOCUMENTOS_USUARIO}`, ''))
                    }
                    datosDeOperacionesRealizadas.push({ coleccion: ACCIONES.DOCUMENTOS_USUARIO, operacion: 'POST', id: rta[0]._id, rtaOperacion: rta })
                    registroDocumentoUsuario = rta
                    break;
                default:
                    break;
            }

        }

        // Al finalizar crea el documento vigente
        const rtaDocumentoVigente = await administraDocumentosVigentes(
            {
                tipo: TIPOS_CERTIFICADOS.A,
                coleccion: ACCIONES.CERTIFICADO_A,
                idColeccionRelacionada: datosDocumentosUsuario.origen.idServer, // id del certificado A
                datosDocumento: registroDocumentoUsuario[0],
                idPartidaInmobiliaria: null,
                idUsuario,
                body: req.body,
                urlMongo
            }
        )
        if (!rtaDocumentoVigente.ok) {
            res.status(500)
            return res.json(await armaReturn(500, `error al crear registro en ${ACCIONES.DOCUMENTOS_VIGENTES}`, ''))
        }
        // De lo contrario, agrega la operacion a los datos de operaciones realizadas
        datosDeOperacionesRealizadas.push(...rtaDocumentoVigente.data.datosDeOperacionesRealizadas)

        // Elimina la cache de las colecciones afectadas
        eliminaCacheAColeccionesAfectadas({ operaciones: datosDeOperacionesRealizadas })

        // Notifica por socket a las colecciones afectadas
        notificaAColeccionesAfectadas({ operaciones: datosDeOperacionesRealizadas, urlMongo })

        // Devuelve la respuesta con el registro creado
        res.status(200)
        return res.json(await armaReturn(200, 'ok', registroDocumentoUsuario))



    } catch (error) {
        console.log(error);
        res.status(500)
        return res.json(await armaReturn(500, 'error interno en el servidor', ''))
    }
}


module.exports = {
    creaCertificadoPP,
    creaCertificadoA
}
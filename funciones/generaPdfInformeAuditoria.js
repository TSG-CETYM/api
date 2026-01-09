const path = require('path');
const fs = require('fs');
const { pdfService } = require('../helpers/pdfService');
const { armaReturn } = require("../helpers/funciones");
const { format } = require('@fast-csv/format');

const PathPublicoBase = `${process.env.BASE_PATH_PUBLICO_Y_PRIVADO}/publico`

const ASSETS_PATH_PDF = {
    LOGO_CETYM: path.join(PathPublicoBase, 'Cetym-logo.png'),
}

function getImageDataURL(localPath) {
    return 'data:image/png;base64,' + fs.readFileSync(localPath, 'base64');
}

// Funcion encargada de normalizar el texto para el CSV
function normalizarTexto(texto) {
  return texto.replace(/[.,;()]/g, '').trim();
}

// Funcion encargada de formatear la fecha para el informe
function formatDateTime(isoString, utc = true) {
    const date = new Date(isoString);
    return date.toLocaleString('es-ES', {
        timeZone: 'UTC',
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
    }).replace(',', '');

}

function formateaImporteMoneda({ importe, simboloMoneda = '$', cantidadDecimales = 2 }) {
  try {
    const numero = parseFloat(importe);
    if (isNaN(numero)) throw new Error('Importe inválido');

    const formatter = new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: 'ARS',
      currencyDisplay: 'symbol',
      minimumFractionDigits: cantidadDecimales,
      maximumFractionDigits: cantidadDecimales
    });

    // Reemplazamos el símbolo predeterminado por el que se pase como parámetro
    return formatter.format(numero).replace(/^(\D+)/, simboloMoneda);
  } catch (e) {
    console.error('Error al formatear importe:', e.message);
    return String(importe);
  }
}

function redondeo(valor, decimales) {
  try {
    const num = parseFloat(String(valor).replace(',', '.')) || 0;
    const mod = Math.pow(10, decimales);
    return Math.round(num * mod) / mod;
  } catch (error) {
    console.error('Error en redondeo:', error);
    return 0;
  }
}

function obtenerCantidadYUnidad(cantidadKG, decimales = 0) {
  const unidad = cantidadKG > 10000 ? 'TN' : 'Kg';
  const divisor = cantidadKG > 10000 ? 1000 : 1;
  let cantidad = cantidadKG / divisor;

  if (decimales > 0) {
    cantidad = redondeo(cantidad, decimales);
  }

  return { cantidad, unidad, divisor };
}


const productos = {
    'HV': 'Hoja Verde',
    'YMC': 'Yerba Mate Canchada',
    'YME': 'Yerba Mate Estacionada',
    'YMM': 'Yerba Mate Molida',
    'YMF': 'Yerba Mate Fraccionada',
    'NI': 'ninguno'
}

const estados = {
    'A': 'Aprobado',
    'S': 'En supervisión',
    'B': 'Bloqueado',
    '': 'Cancelado',
}

const colecciones = {
    'usuario': 'Usuario',
    'plantaProcesamiento': 'Planta Procesamiento',
    'partidaInmobiliaria': 'Partida Inmobiliaria',
    'deposito': 'Depósito',
}

const tipoDocumentos = {
    CA: 'Certificado A',
    PP: 'Producción Primaria',
}


function formatMinutes(min) {
    if (min >= 60) return `${Math.floor(min / 60)}h`;
    return `${Math.round(min)}min`;
}

const generaEstructuraInforme = ({ datos, estadisticas, fechaDesde, fechaHasta, fechaGeneracionInforme, limiteAlcanzado }) => {
    try {
        const fechaGeneracion = formatDateTime(fechaGeneracionInforme)
        const leyendaLimite = limiteAlcanzado ? { text: 'Existen más datos, pero se alcanzó el límite máximo de registros.', alignment: 'center', fontSize: 10, margin: [0, 5, 0, 5] } : {}
        const headers = [
            'ADMINISTRADOR',
            'DESCRIPCION',
            'FECHA FIN',
            'COLECCIÓN',
            'ESTADO FIN',
            'TIEMPO TRANSCURRIDO'
        ];
        let textFechas = []
        if (fechaDesde && fechaHasta) {
            textFechas = [
                'Correspondiente al período comprendido entre ',
                { text: formatDateTime(fechaDesde), bold: true },
                ' y ',
                { text: formatDateTime(fechaHasta), bold: true },
            ]
        }

        const body = [
            headers.map(h => ({ text: h, style: 'tableHeader', margin: [0, 4] })),
            ...datos.map(it => [
                { text: it.usuarioNombre, style: 'tableBody' },
                { text: it.descripcion, style: 'tableBody' },
                { text: formatDateTime(it.fechaFin), style: 'tableBody' },
                { text: colecciones[it.coleccion] ?? it.coleccion, style: 'tableBody' },
                { text: estados[it.estadoFin] ?? 'Cancelado', style: 'tableBody' },
                { text: formatMinutes(it.minutosTranscurridos), style: 'tableBody' }
            ])
        ];

        /* === 2. Tarjetas de estadísticas ==================================== */

        const statCards = [];
        for (let i = 0; i < estadisticas.length; i += 2) {
            const pair = estadisticas.slice(i, i + 2);          // de a dos columnas

            statCards.push({
                columns: pair.map(card => {
                    // Aseguramos que aparezcan todos los estados posibles
                    const filasEstados = Object.keys(estados).map(code => {
                        const encontrado = card.estados.find(e => e.estadoFin === code);
                        return encontrado || { estadoFin: code, total: '0' };
                    });

                    return {
                        width: '50%',
                        margin: [0, 0, 10, 10],
                        table: {
                            widths: ['*'],
                            body: [
                                /* Cabecera */
                                [{
                                    text: `Usuario: ${card.usuarioNombre}`,
                                    fillColor: '#88BF54',
                                    color: 'white',
                                    bold: true,
                                    alignment: 'center',
                                    margin: [0, 4],
                                    border: [false, false, false, false]
                                }],
                                /* Estados */
                                ...filasEstados.map(r => [{
                                    columns: [
                                        { text: estados[r.estadoFin] ?? 'Cancelado', width: '*', style: 'statLabel' },
                                        { text: r.total ? `Total: ${r.total}` : ' ', width: 'auto', style: 'statValue' }
                                    ],
                                    margin: [0, 2],
                                    border: [false, false, false, false]
                                }]),
                                /* Promedio global */
                                [{
                                    text: `Tiempo promedio: ${formatMinutes(card.promedioMinutosTotal)}`,
                                    alignment: 'right',
                                    bold: true,
                                    margin: [0, 4],
                                    border: [false, false, false, false]
                                }]
                            ]
                        },
                        layout: {
                            hLineColor: () => '#CCCCCC',
                            vLineWidth: () => 0,
                            hLineWidth: () => 0.5
                        }
                    };
                })
            });
        }


        /* === 3. Definición del documento ==================================== */

        const estructura = {
            pageSize: 'A4',
            pageMargins: [40, 50, 40, 60],
            background: (_pg, size) => ({
                image: getImageDataURL(ASSETS_PATH_PDF.LOGO_CETYM),
                width: 300,
                opacity: 0.08,
                absolutePosition: { x: (size.width - 300) / 2, y: (size.height - 300) / 2 }
            }),
            content: [
                /* Portada rápida */
                {
                    columns: [
                        { image: getImageDataURL(ASSETS_PATH_PDF.LOGO_CETYM), width: 150, alignment: 'center', margin: [0, 10] },
                        {
                            stack: [
                                { text: `Fecha Generación: ${fechaGeneracion}`, alignment: 'right', fontSize: 10 },
                            ],
                            margin: [0, 10]
                        }
                    ]
                },
                { text: 'Informe de Auditorías', style: 'documentTitle', alignment: 'center', margin: [0, 30, 0, 20] },
                {
                    text: [
                        'Se presenta el informe de auditorías realizadas en la plataforma ',
                        { text: 'CeTYM - Centro de transacción de Yerba Mate Producción Primaria e Industrial', bold: true },
                        '. ',
                        ...textFechas,
                        '\nEl presente informe fue generado el ',
                        { text: fechaGeneracion, bold: true },
                    ],
                    fontSize: 11,
                    margin: [0, 0, 0, 15]
                },

                /* Tabla principal */
                {
                    table: { headerRows: 1, widths: Array(6).fill('16.6%'), body },
                    layout: {
                        fillColor: row => row === 0 ? '#88BF54' : (row % 2 === 0 ? '#F5F5F5' : null),
                        hLineColor: () => '#CCCCCC',
                        vLineWidth: () => 0,
                        hLineWidth: () => 0.5
                    }
                },
                leyendaLimite,

                /* Estadísticas */
                { text: 'Estadísticas por usuario', style: 'subTitle', margin: [0, 10, 0, 10] },
                ...statCards
            ],

            /* Estilos mínimos */
            styles: {
                documentTitle: { fontSize: 16, bold: true },
                subTitle: { fontSize: 13, bold: true },
                tableHeader: { fontSize: 9, bold: true, color: 'white', alignment: 'center' },
                tableBody: { fontSize: 9, alignment: 'center' },
                statLabel: { fontSize: 9 },
                statValue: { fontSize: 9, alignment: 'right' }
            }
        };

        return {
            ok: true,
            data: estructura,
            msj: 'Estructura del informe generada correctamente'
        }
    } catch (error) {
        console.log('Error al generar la estructura del informe: ', error);
        return {
            ok: false,
            msj: 'Error al generar informe',
        }
    }
}



const generaPdfInforme = async ({ datos, estadisticas, fechaDesde, fechaHasta, fechaGeneracionInforme, limiteAlcanzado = false }) => {

    try {
        // Verifica que se envien todos los campos necesarios para hacer el certificado
        if (!datos || !estadisticas || !fechaDesde || !fechaHasta || !fechaGeneracionInforme) {
            throw new Error('Faltan datos para generar el PDF');
        }

        // Genera la estructura del informe
        const estructura = generaEstructuraInforme({ datos, estadisticas, fechaDesde, fechaHasta, fechaGeneracionInforme, limiteAlcanzado });
        if (!estructura.ok) {
            throw new Error(estructura.msj);
        }

        // Guarda el PDF en la ruta destino
        const pdf = pdfService.printer.createPdfKitDocument(estructura.data);

        return {
            ok: true,
            msj: 'Pdf generado correctamente',
            data: pdf
        }

    } catch (error) {
        console.log('Error al generar el PDF del informe: ', error);
        return {
            ok: false,
            msj: 'Error al generar el PDF del informe'
        }
    }
}



const generaCSVInforme = async ({ res, datosCSV }) => {
    try {
        const { datos = [], estadisticas = [] } = datosCSV ?? {};

        // Validación
        if (datos.length === 0 && estadisticas.length === 0) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'Faltan datos para generar el informe.', '');
            return res.json(rtaReturn);
        }

        // Headers HTTP
        res.setHeader('Content-Disposition', 'attachment; filename="reporte_auditorias.csv"');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');

        // Un único writer CSV; no usamos headers automáticos para poder
        // escribir múltiples secciones con distintos encabezados.
        const csvStream = format({
            headers: false,
            delimiter: ';',
            writeBOM: true, // EF BB BF
            encoding: 'utf8',
        });

        csvStream.pipe(res);

        // =========================
        // Sección 1: Datos
        // =========================
        if (datos.length) {
            // Encabezado de la primera sección
            csvStream.write([
                'ADMINISTRADOR',
                'DESCRIPCION',
                'FECHA ACTUALIZACIÓN',
                'COLECCIÓN',
                'ESTADO FIN',
                'TIEMPO TRANSCURRIDO',
            ]);

            for (const item of datos) {
                csvStream.write([
                    item?.usuarioNombre ?? '',
                    item?.descripcion ?? '',
                    formatDateTime(item?.fechaFin),
                    (typeof colecciones !== 'undefined' && colecciones?.[item?.coleccion]) ?? item?.coleccion ?? '',
                    (typeof estados !== 'undefined' && estados?.[item?.estadoFin]) ?? item?.estadoFin ?? '',
                    formatMinutes(item?.minutosTranscurridos),
                ]);
            }
        }

        // =========================
        // Sección 2: Estadísticas
        // =========================
        if (estadisticas.length) {
            // Separación visual si también hubo datos
            if (datos.length) {
                csvStream.write(['']);                       // línea en blanco
                csvStream.write(['ESTADÍSTICAS POR USUARIO']); // título como fila
                csvStream.write(['']);                       // línea en blanco
            }
            // Encabezado de estadísticas
            csvStream.write([
                'USUARIO',
                'APROBADO',
                'EN SUPERVISIÓN',
                'BLOQUEADO',
                'CANCELADO',
                'TIEMPO PROMEDIO',
            ]);

            for (const item of estadisticas) {
                const estadosMap = {};
                for (const e of (item?.estados ?? [])) {
                    estadosMap[e?.estadoFin] = {
                        total: e?.total,
                        promedio: e?.promedioMinutos,
                    };
                }

                csvStream.write([
                    item?.usuarioNombre ?? '',
                    estadosMap['A']?.total ?? 0,
                    estadosMap['S']?.total ?? 0,
                    estadosMap['B']?.total ?? 0,
                    estadosMap['']?.total ?? 0,
                    formatMinutes(item?.promedioMinutosTotal),
                ]);
            }
        }

        // Cierra el writer; al finalizar, el pipe cerrará `res` automáticamente.
        csvStream.write([`#FIN_DE_ARCHIVO | totalRegistros=${datos.length + estadisticas.length}`]);
        csvStream.end();


    } catch (error) {
        console.log('Error al generar el CSV del informe: ', error);
        if (!res.headersSent) {
            res.status(500);
            const rtaReturn = await armaReturn(500, 'Error al generar el CSV del informe.', error.message);
            return res.json(rtaReturn);
        }
    }
};


const generaCSVInformeNuevosContibuyentes = async ({ res, datosCSV }) => {
    try {
        // Valida que se envien los datos necesarios para generar el CSV
        if (!datosCSV) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'Faltan datos para generar el informe.', '');
            return res.json(rtaReturn);
        }

        // Set headers para la respuesta
        res.setHeader('Content-Disposition', 'attachment; filename="reporte_auditorias.csv"');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');


        // Configuración del stream CSV, delimitamos por punto y coma y UTF-8 (para los acentos)
        const csvStream = format({
            headers: true,
            delimiter: ';',
            writeBOM: true,     // <── fast-csv enviará EF BB BF al empezar :contentReference[oaicite:0]{index=0}
            encoding: 'utf8'    // <── fuerza UTF-8 en todos los buffers
        });

        csvStream.pipe(res); // No cerramos el stream automáticamente, lo haremos al final

        // Si hay datos, escribimos el encabezado
        if (datosCSV && datosCSV.length) {
            datosCSV.forEach((item) => {
                const fechaCreacion = formatDateTime(item.fechaCreacionContribuyente); // Formateamos la fecha de fin
                const actividades = item.actividadesATM.map(actividad => `(${actividad.codigoAtm}) ${normalizarTexto(actividad.descripcionActividadAtm)}`);
                csvStream.write({
                    'DENOMINACION': item.denominacion,
                    'FECHA CREACION': fechaCreacion,
                    'CUIT': item.CUIT,
                    'CERTIFICADO A': item.tieneCertificadoA ? 'Sí' : 'No',
                    'ACTIVIDADES': actividades.join(', '),
                });
            });
        }

        csvStream.write([`#FIN_DE_ARCHIVO | totalRegistros=${datosCSV.length}`]);
        csvStream.end(); // Cerramos la parte de datos

    } catch (error) {
        if (!res.headersSent) {
            res.status(500);
            const rtaReturn = armaReturn(500, 'Error al generar el CSV del informe.', error.message);
            return res.json(rtaReturn);
        }
    }
};


const generaCSVInformeCertificadosA = async ({ res, datosCSV }) => {
    try {
        // Valida que se envien los datos necesarios para generar el CSV
        if (!datosCSV) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'Faltan datos para generar el informe.', '');
            return res.json(rtaReturn);
        }

        // Set headers para la respuesta
        res.setHeader('Content-Disposition', 'attachment; filename="reporte_certificados_a.csv"');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');


        // Configuración del stream CSV, delimitamos por punto y coma y UTF-8 (para los acentos)
        const csvStream = format({
            headers: true,
            delimiter: ';',
            writeBOM: true,     // <── fast-csv enviará EF BB BF al empezar :contentReference[oaicite:0]{index=0}
            encoding: 'utf8'    // <── fuerza UTF-8 en todos los buffers
        });

        csvStream.pipe(res); // No cerramos el stream automáticamente, lo haremos al final

        // Si hay datos, escribimos el encabezado
        if (datosCSV && datosCSV.length) {
            datosCSV.forEach((item) => {
                const fechaCreacion = formatDateTime(item.fechaEmisionCertificado); // Formateamos la fecha
                csvStream.write({
                    'DENOMINACION': item.denominacion,
                    'CUIT': item.CUIT,
                    'FECHA EMISIÓN CERTIFICADO': fechaCreacion,
                });
            });
        }

        csvStream.write([`#FIN_DE_ARCHIVO | totalRegistros=${datosCSV.length}`]);
        csvStream.end(); // Cerramos la parte de datos

    } catch (error) {
        if (!res.headersSent) {
            res.status(500);
            const rtaReturn = armaReturn(500, 'Error al generar el CSV del informe.', error.message);
            return res.json(rtaReturn);
        }
    }
};


const generaCSVInformesTotalizadores = async ({
    res,
    datosCSV,
    coleccion
}) => {
    try {
        // Valida que se envien los datos necesarios para generar el CSV
        if (!datosCSV || !Array.isArray(datosCSV) || datosCSV.length == 0) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'Faltan datos para generar el informe.', '');
            return res.json(rtaReturn);
        }

        // Set headers para la respuesta
        res.setHeader('Content-Disposition', 'attachment; filename="reporte_certificados_a.csv"');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');

        // Configuración del stream CSV, delimitamos por punto y coma y UTF-8 (para los acentos)
        const csvStream = format({
            headers: true,
            delimiter: ';',
            writeBOM: true,     // <── fast-csv enviará EF BB BF al empezar :contentReference[oaicite:0]{index=0}
            encoding: 'utf8'    // <── fuerza UTF-8 en todos los buffers
        });

        csvStream.pipe(res); // No cerramos el stream automáticamente, lo haremos al final

        switch (coleccion) {
            case 'usuario':
                for (const item of datosCSV) {
                    const actividades = item.actividades?.map(actividad =>
                        `(${actividad.codigoAtm}) ${normalizarTexto(actividad.descripcionActividadAtm)}`
                    ) || [];
                    const ubicacion = `${item.descripcionLocalidad}, ${item.descripcionDepartamento}, ${item.descripcionProvincia}`;

                    csvStream.write({
                        'DENOMINACION': item.denominacion,
                        'CUIT': item.cuit,
                        'ACTIVIDADES': actividades.join(', '),
                        'UBICACIÓN': ubicacion,
                        'ES NUEVO CONTRIBUYENTE': item.esNuevoContribuyente ? 'Sí' : 'No',
                        'FECHA CREACIÓN': formatDateTime(item.fechaCreacion)
                    });
                }
                break
            case 'partidaInmobiliaria':
                for (const item of datosCSV) {
                    const ubicacion = `${item.descripcionLocalidad}, ${item.descripcionDepartamento}, ${item.descripcionProvincia}`;
                    csvStream.write({
                        'DENOMINACION': item.denominacion,
                        'CUIT': item.cuit,
                        'TOTAL HECTAREAS': item.totalHectareas,
                        'TENENCIA TIERRA': item.tenenciaTierra,
                        'UBICACIÓN': ubicacion,
                    });
                }
                break
            case 'documentosVigentes':
                for (const item of datosCSV) {
                    const fechaCreacion = formatDateTime ? formatDateTime(item.fechaEmisionCertificado) : item.fechaEmisionCertificado;
                    const tipoDocumento = tipoDocumentos?.[item.tipoDocumento] ?? item.tipoDocumento;
                    csvStream.write({
                        'DENOMINACION': item.denominacion,
                        'CUIT': item.cuit,
                        'FECHA EMISIÓN CERTIFICADO': fechaCreacion,
                        'TIPO DOCUMENTO': tipoDocumento
                    });
                }
                break
            default:
                break
        }


        csvStream.write([`#FIN_DE_ARCHIVO | totalRegistros=${datosCSV.length}`]);


        csvStream.end(); // Cerramos la parte de datos

    } catch (error) {
        console.log('Error al generar el CSV del informe: ', error);

        if (!res.headersSent) {
            res.status(500);
            const rtaReturn = armaReturn(500, 'Error al generar el CSV del informe.', error.message);
            return res.json(rtaReturn);
        }
    }
};


const generaCSVInformeRegistrosPesaje = async ({ res, datosCSV }) => {
    try {
        // Valida que se envien los datos necesarios para generar el CSV
        if (!datosCSV) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'Faltan datos para generar el informe.', '');
            return res.json(rtaReturn);
        }

        // Set headers para la respuesta
        res.setHeader('Content-Disposition', 'attachment; filename="reporte_pesajes.csv"');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');


        // Configuración del stream CSV, delimitamos por punto y coma y UTF-8 (para los acentos)
        const csvStream = format({
            headers: true,
            delimiter: ';',
            writeBOM: true,     // <── fast-csv enviará EF BB BF al empezar :contentReference[oaicite:0]{index=0}
            encoding: 'utf8'    // <── fuerza UTF-8 en todos los buffers
        });

        csvStream.pipe(res); // No cerramos el stream automáticamente, lo haremos al final

        // Si hay datos, escribimos el encabezado
        if (datosCSV && datosCSV.length) {
            datosCSV.forEach((item) => {
                csvStream.write({
                    'NRO PATENTE': item.data.nroPatente,
                    'FECHA PESAJE': formatDateTime(item.data.fechaHoraPesaje),
                    'PESO BRUTO': item.data.pesoBruto,
                    'PESO NETO': item.data.pesoNeto,
                });
            });
        }

        csvStream.write([`#FIN_DE_ARCHIVO | totalRegistros=${datosCSV.length}`]);
        csvStream.end(); // Cerramos la parte de datos

    } catch (error) {
        if (!res.headersSent) {
            res.status(500);
            const rtaReturn = armaReturn(500, 'Error al generar el CSV del informe.', error.message);
            return res.json(rtaReturn);
        }
    }
};

const generaCSVInformeLiquidacion = async ({ res, datosCSV }) => {
    try {
        // Valida que se envien los datos necesarios para generar el CSV
        if (!datosCSV) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'Faltan datos para generar el informe.', '');
            return res.json(rtaReturn);
        }

        // Set headers para la respuesta
        res.setHeader('Content-Disposition', 'attachment; filename="liquidaciones.csv"');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');


        // Configuración del stream CSV, delimitamos por punto y coma y UTF-8 (para los acentos)
        const csvStream = format({
            headers: true,
            delimiter: ';',
            writeBOM: true,     // <── fast-csv enviará EF BB BF al empezar :contentReference[oaicite:0]{index=0}
            encoding: 'utf8'    // <── fuerza UTF-8 en todos los buffers
        });

        csvStream.pipe(res); // No cerramos el stream automáticamente, lo haremos al final
        // Si hay datos, escribimos el encabezado
        if (datosCSV && datosCSV.length) {
            datosCSV.forEach((item) => {
                const cant = obtenerCantidadYUnidad(item.Cantidad);
                csvStream.write({
                    'FECHA': formatDateTime(item.Fecha),
                    'VENDEDOR': item.Vendedor,
                    'PRODUCTO': productos[item.Producto.toUpperCase()] || item.Producto,
                    'FACTURA GENERADA': item.Factura ? item.Factura.toString() : '',
                    'LIQUIDACION EN CTA. CTE.': item.Liquidación ? 'Liquidación en Cta Cte' : 'Liquidación de Contado',
                    'CANTIDAD': `${cant.cantidad} ${cant.unidad}`,
                    'IMPORTE TOTAL': formateaImporteMoneda({importe:item.Importe.toString() }),
                });
            });
        }

        csvStream.write([`#FIN_DE_ARCHIVO | totalRegistros=${datosCSV.length}`]);
        csvStream.end(); // Cerramos la parte de datos

    } catch (error) {
        console.log('Error al generar el CSV del informe: ', error);
        
        if (!res.headersSent) {
            res.status(500);
            const rtaReturn = armaReturn(500, 'Error al generar el CSV del informe.', error.message);
            return res.json(rtaReturn);
        }
    }
};

module.exports = {
    generaPdfInforme,
    generaCSVInforme,
    generaCSVInformeNuevosContibuyentes,
    generaCSVInformeCertificadosA,
    generaCSVInformesTotalizadores,
    generaCSVInformeRegistrosPesaje,
    generaCSVInformeLiquidacion
}
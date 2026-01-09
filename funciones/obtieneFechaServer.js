


// Esta funcion es la replica de funcion que usan del lado del cliente Flutter para guardar una fecha
function obtieneFechaArgentina() {
    const nowUtc = new Date();

    // Obtener la diferencia horaria de Argentina en minutos
    // Argentina tiene una diferencia horaria de -3 con respecto a UTC
    const offsetArgentina = -180; // -3 * 60

    // Convertir la hora UTC a la hora de Argentina
    let fechaString = new Date(nowUtc.getTime() + offsetArgentina * 60 * 1000).toISOString();
    // Expresión regular para detectar formato ISODate
    const isoRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
    if (isoRegex.test(fechaString)) {
        return fechaString;
    }

    // Expresión regular para validar formato DD/MM/YYYY
    const dateRegex = /^(\d{2})\/(\d{2})\/(\d{4})$/;
    const match = fechaString.match(dateRegex);

    if (match) {
        const day = parseInt(match[1], 10);
        const month = parseInt(match[2], 10);
        const year = parseInt(match[3], 10);

        // Crear objeto Date en UTC (mes - 1 porque en JS los meses van de 0 a 11)
        const date = new Date(Date.UTC(year, month - 1, day));

        // Validar que la fecha generada coincida con los valores originales
        if (
            date.getUTCFullYear() === year &&
            date.getUTCMonth() === month - 1 &&
            date.getUTCDate() === day
        ) {
            return date.toISOString(); // YYYY-MM-DDTHH:MM:SS.sssZ
        } else {
            console.log(`La fecha no es válida: ${fechaString}`);
            return null;
        }
    } else {
        console.log(`La fecha no cumple con el formato DD/MM/YYYY: ${fechaString}`);
        return null;
    }
}





exports.function = async  () =>{
    try {
        const fecha = new Date(obtieneFechaArgentina());
        return {"error":fecha ? false : true,"valor":fecha}
    } catch (error) {
        return {"error":true,"valor":""}
    }
    
}

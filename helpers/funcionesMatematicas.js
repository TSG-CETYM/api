// Funciones matematicas usadas en operaciones atomicas


/**
 * Redondear un número a una cantidad de decimales
 * @param {number} valor
 * @param {number} decimales
 * @returns {number} numero o null si hay un error
 */
const calculaRedondeo = (valor, decimales)  => {
    const mod = Math.pow(10, decimales);
    try {
      return Math.round(valor * mod) / mod;
    } catch (error) {
      return null;
    }
}


module.exports = {
    calculaRedondeo
};
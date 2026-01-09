
const { MongoClient } = require('mongodb');

let _db;



class MongoConexion{
  constructor() {
    // Verificar si ya existe una instancia
    if (MongoConexion.instance) return MongoConexion.instance;
    this.instanciasDeConexion = {};
    MongoConexion.instance = this;
    return this;
  }

  initDb = async (url, returnClient = false) => {
    if (this.instanciasDeConexion[url] && !this.instanciasDeConexion[url].error && this.instanciasDeConexion[url].db) return returnClient ? this.instanciasDeConexion[url].client : this.instanciasDeConexion[url].db;
    let db = null;
    let cliente = null
    await MongoClient.connect(url, {maxPoolSize:20})
    .then(client => {
      this.instanciasDeConexion[url] = {db:client.db(),client: client,error:false};
      cliente = client;
      db = client.db();
    })
    .catch(err => {
      this.instanciasDeConexion[url] = {db:null,client:null, error:true};
    });
    return  returnClient ? cliente : db
  }

}




//const initDb = async callback => {
//  // Comprueba si esta iniciada
//  if (_db) {
//    return callback(null, _db);
//  }
//  // Se conecta a la base de datos
//  await MongoClient.connect(process.env.MONGODB, {maxPoolSize:20})
//    .then(client => {
//      // Asigna la db a la variable 
//      _db = client.db();
//      // Devuelve la db
//      callback(null, _db);
//    })
//    .catch(err => {
//      callback(err);
//    });
//};
//
//async function checkDb(db) {
//  let rta = db;
//  if (!db) {
//      db = await initDb((err, mongodbPass ) => {
//          if (err) {
//          } else {
//              rta = mongodbPass
//          }
//      });    
//  }
//  return rta
//}



module.exports = {
  // initDb,
  // checkDb,
  MongoConexion
};
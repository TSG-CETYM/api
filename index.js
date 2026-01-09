global.tokenATM = {
    token: null,
    expiresAt: null
};

require('dotenv').config();
const path = require('path'); 
require('dotenv').config({ path: path.join(__dirname, '.env') });

const Server = require('./models/server');


const server = new Server();

server.listen();


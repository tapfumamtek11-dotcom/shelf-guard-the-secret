const { createAppHandler } = require('../server');

const handler = createAppHandler();

module.exports = (req, res) => handler(req, res);

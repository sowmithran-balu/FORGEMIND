const path = require('node:path');

module.exports = {
  mainEntry: path.resolve(__dirname, '../../../../electron/main.cjs'),
  launchEntry: path.resolve(__dirname, '../../../../electron/launch.cjs'),
};

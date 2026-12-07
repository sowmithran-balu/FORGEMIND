const path = require('node:path');

module.exports = {
  preloadEntry: path.resolve(__dirname, '../../../../electron/preload.cjs'),
};

// Junta ao app.json o ficheiro do Firebase (notificações), só quando ele existe.
const fs = require('fs');
const path = require('path');

module.exports = ({ config }) => {
  const firebase = path.join(__dirname, 'google-services.json');
  if (!fs.existsSync(firebase)) return config;
  return { ...config, android: { ...config.android, googleServicesFile: './google-services.json' } };
};

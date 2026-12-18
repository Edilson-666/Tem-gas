// Junta ao app.json a chave do Google Maps, lida da variável GOOGLE_MAPS_API_KEY
// (no GitHub fica guardada em Settings › Secrets and variables › Actions).
module.exports = ({ config }) => ({
  ...config,
  plugins: [
    ...(config.plugins ?? []),
    ['react-native-maps', { androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY ?? '' }],
  ],
});

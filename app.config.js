module.exports = ({ config }) => {
  const googleServicesFile = process.env.NOVA_ANDROID_GOOGLE_SERVICES_FILE;
  if (!googleServicesFile) return config;
  return { ...config, android: { ...config.android, googleServicesFile } };
};

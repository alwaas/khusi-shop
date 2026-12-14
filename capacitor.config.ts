/**
 * Optional Capacitor Native Android/iOS Wrapper Configuration.
 * Wraps the live/self-hosted PWA cleanly without bundling paid SDK dependencies.
 * Usage:
 *   npm install -D @capacitor/cli @capacitor/core
 *   npx cap add android
 *   npx cap sync android
 */
const capacitorConfig = {
  appId: "in.khusimobile.erp",
  appName: "Khusi Shop ERP",
  webDir: "public",
  server: {
    url: process.env.CAPACITOR_SERVER_URL || "http://192.168.1.9:3000",
    cleartext: true,
  },
  android: {
    allowMixedContent: true,
  },
};

export default capacitorConfig;

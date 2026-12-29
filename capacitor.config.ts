// Capacitor configuration for the Android APK (see .github/workflows/android.yml).
// Typed loosely so `tsc -b` passes before @capacitor/cli is installed locally;
// after `npm install`, cap sync uses this file as-is.
const config = {
  appId: "os.xgrowth.app",
  appName: "X GROWTH OS",
  webDir: "dist",
  server: {
    androidScheme: "https",
  },
  android: {
    backgroundColor: "#05070d",
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: "#05070d",
      androidSplashResourceName: "splash",
      showSpinner: false,
    },
  },
};

export default config;

// Capacitor configuration for the Android APK (see .github/workflows/android.yml).
// @capacitor/cli is a pinned devDependency (7.x); `cap sync` uses this file.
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
};

export default config;

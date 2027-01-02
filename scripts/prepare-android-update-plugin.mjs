import { expectedAndroidVersionCode } from "./validate-android-apk-metadata.mjs";
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const androidRoot = join(process.cwd(), "android");
const config = await readFile("capacitor.config.ts", "utf8");
const appId = config.match(/appId:\s*["']([^"']+)["']/)?.[1];
if (appId !== "os.xgrowth.app") throw new Error("Android update plugin only supports the preserved os.xgrowth.app package ID");

const version = process.env.XGOS_ANDROID_VERSION ?? JSON.parse(await readFile("package.json", "utf8")).version;
const parsed = version.match(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
if (!parsed) throw new Error(`Android version must be strict semantic version X.Y.Z: ${version}`);
const versionCode = expectedAndroidVersionCode(version);
if (versionCode === null) throw new Error("Android version is outside the supported monotonic versionCode range");

async function findFile(folder, filename, found = []) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) await findFile(path, filename, found);
    else if (entry.name === filename) found.push(path);
  }
  return found;
}

const activities = await findFile(join(androidRoot, "app/src/main/java"), "MainActivity.java");
if (activities.length !== 1) throw new Error(`Expected one generated MainActivity.java, found ${activities.length}`);
const activityPath = activities[0];
let activity = await readFile(activityPath, "utf8");
activity = activity.replace(/^package\s+[^;]+;/m, `package ${appId};`);
if (!activity.includes("import com.getcapacitor.BridgeActivity;")) throw new Error("Generated Android MainActivity is not the supported Capacitor template");
if (/registerPlugin\s*\(\s*AndroidApkUpdatePlugin/.test(activity)) throw new Error("Android update plugin was already registered");
if (!/public class MainActivity extends BridgeActivity\s*\{\s*\}/.test(activity)) throw new Error("Refusing to overwrite a customized MainActivity");
activity = activity.replace("import com.getcapacitor.BridgeActivity;", "import android.os.Bundle;\nimport com.getcapacitor.BridgeActivity;");
activity = activity.replace(
  /public class MainActivity extends BridgeActivity\s*\{\s*\}/,
  "public class MainActivity extends BridgeActivity {\n    @Override\n    public void onCreate(Bundle savedInstanceState) {\n        registerPlugin(AndroidApkUpdatePlugin.class);\n        super.onCreate(savedInstanceState);\n    }\n}",
);
await writeFile(activityPath, activity);

const appGradlePath = join(androidRoot, "app/build.gradle");
let appGradle = await readFile(appGradlePath, "utf8");
appGradle = appGradle.replace(/namespace\s+["'][^"']+["']/, `namespace "${appId}"`);
appGradle = appGradle.replace(/applicationId\s+["'][^"']+["']/, `applicationId "${appId}"`);
appGradle = appGradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
appGradle = appGradle.replace(/versionName\s+["'][^"']*["']/, `versionName "${version}"`);
if (!appGradle.includes(`namespace "${appId}"`) || !appGradle.includes(`applicationId "${appId}"`)
  || !appGradle.includes(`versionCode ${versionCode}`) || !appGradle.includes(`versionName "${version}"`)) {
  throw new Error("Could not set the generated Android package ID and version safely");
}
await writeFile(appGradlePath, appGradle);

const manifestPath = join(androidRoot, "app/src/main/AndroidManifest.xml");
let manifest = await readFile(manifestPath, "utf8");
if (!manifest.includes("android.permission.REQUEST_INSTALL_PACKAGES")) {
  manifest = manifest.replace("<application", "<uses-permission android:name=\"android.permission.REQUEST_INSTALL_PACKAGES\" />\n\n    <application");
}
if (!manifest.includes("${applicationId}.fileprovider")) throw new Error("Generated Capacitor FileProvider is required for user-confirmed APK installation");
await writeFile(manifestPath, manifest);

const packagePath = join(androidRoot, "app/src/main/java", ...appId.split("."));
await mkdir(packagePath, { recursive: true });
for (const filename of ["AndroidApkUpdatePlugin.java", "ApkArtifactVerifier.java", "DownloadCancellation.java"]) {
  await copyFile(join("android-update", filename), join(packagePath, filename));
}
const unitTestPath = join(androidRoot, "app/src/test/java", ...appId.split("."));
await mkdir(unitTestPath, { recursive: true });
for (const filename of ["ApkArtifactVerifierTest.java", "DownloadCancellationTest.java"]) {
  await copyFile(join("android-update/tests", filename), join(unitTestPath, filename));
}
const filePaths = join(androidRoot, "app/src/main/res/xml/file_paths.xml");
const providerPaths = await readFile(filePaths, "utf8");
if (!providerPaths.includes("<cache-path")) throw new Error("Capacitor cache FileProvider path is required for temporary APK handoff");

console.log(`Prepared Android update plugin for ${appId} ${version} (versionCode ${versionCode})`);

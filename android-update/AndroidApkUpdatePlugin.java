package os.xgrowth.app;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.StatFs;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "AndroidApkUpdate")
public final class AndroidApkUpdatePlugin extends Plugin {
    private static final String EXPECTED_PACKAGE = "os.xgrowth.app";
    private static final String RELEASE_BASE = "https://github.com/rubeshp21-create/x-growth-os/releases/download/";
    private static final long MAX_APK_BYTES = 200L * 1024L * 1024L;
    private final ExecutorService downloadExecutor = Executors.newSingleThreadExecutor();
    private volatile DownloadCancellation activeCancellation;
    private volatile HttpURLConnection activeConnection;
    private volatile boolean downloadInProgress;
    private File verifiedApk;
    private String verifiedVersion;
    private String verifiedChecksum;

    @Override
    public void load() {
        super.load();
        pruneOldTemporaryApks();
    }

    @PluginMethod
    public void getInstalledAppInfo(PluginCall call) {
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            JSObject result = new JSObject();
            result.put("packageId", getContext().getPackageName());
            result.put("versionName", info.versionName == null ? "" : info.versionName);
            result.put("versionCode", versionCode(info));
            call.resolve(result);
        } catch (PackageManager.NameNotFoundException error) {
            call.reject("Installed application metadata is unavailable", "APP_INFO_UNAVAILABLE", error);
        }
    }

    @PluginMethod
    public void downloadAndVerifyRelease(PluginCall call) {
        final String version = call.getString("version");
        final String packageId = call.getString("packageId");
        final String downloadUrl = call.getString("downloadUrl");
        final String checksum = call.getString("sha256");
        if (!EXPECTED_PACKAGE.equals(packageId) || !validVersion(version) || !validChecksum(checksum)
            || !isExactOfficialAsset(downloadUrl, version)) {
            call.reject("Release metadata is not an approved X GROWTH OS APK", "INVALID_RELEASE_METADATA");
            return;
        }
        try {
            PackageInfo installed = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            if (!isMajorUpgrade(installed.versionName, version)) {
                call.reject("Only a higher major application version can be installed", "NOT_A_MAJOR_UPDATE");
                return;
            }
        } catch (PackageManager.NameNotFoundException error) {
            call.reject("Installed application version is unavailable", "APP_INFO_UNAVAILABLE", error);
            return;
        }
        synchronized (this) {
            if (downloadInProgress) {
                call.reject("An APK download is already in progress", "DOWNLOAD_IN_PROGRESS");
                return;
            }
            discardVerifiedApkLocked();
            downloadInProgress = true;
            activeCancellation = new DownloadCancellation();
        }
        final DownloadCancellation cancellation = activeCancellation;
        downloadExecutor.execute(() -> {
            File destination = null;
            try {
                verifyOfficialReleaseMetadata(version, downloadUrl, checksum, cancellation);
                destination = downloadToCache(downloadUrl, version, cancellation);
                verifyDownloadedApk(destination, version, checksum);
                synchronized (this) {
                    cancellation.throwIfRequested();
                    verifiedApk = destination;
                    verifiedVersion = version;
                    verifiedChecksum = checksum;
                    destination = null;
                }
                JSObject result = new JSObject();
                result.put("version", version);
                call.resolve(result);
            } catch (DownloadCancellation.DownloadCancelledException error) {
                call.reject("APK download cancelled", "DOWNLOAD_CANCELLED", error);
            } catch (InsufficientStorageException error) {
                call.reject("Not enough free storage to safely download the APK", "INSUFFICIENT_STORAGE", error);
            } catch (SecurityException error) {
                call.reject(error.getMessage(), "APK_VERIFICATION_FAILED", error);
            } catch (Exception error) {
                call.reject("APK download or verification failed", "APK_DOWNLOAD_FAILED", error);
            } finally {
                if (destination != null) destination.delete();
                activeConnection = null;
                activeCancellation = null;
                downloadInProgress = false;
            }
        });
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        DownloadCancellation cancellation = activeCancellation;
        if (cancellation != null) cancellation.request();
        HttpURLConnection connection = activeConnection;
        if (connection != null) connection.disconnect();
        JSObject result = new JSObject();
        result.put("cancelled", cancellation != null);
        call.resolve(result);
    }

    @PluginMethod
    public void installVerifiedApk(PluginCall call) {
        final File apk;
        final String version;
        final String checksum;
        synchronized (this) {
            apk = verifiedApk;
            version = verifiedVersion;
            checksum = verifiedChecksum;
            if (apk == null || !apk.isFile() || version == null || checksum == null) {
                call.reject("Download and verify the official APK before installation", "NO_VERIFIED_APK");
                return;
            }
        }
        try {
            verifyDownloadedApk(apk, version, checksum);
        } catch (Exception error) {
            synchronized (this) { discardVerifiedApkLocked(); }
            call.reject("APK verification failed again before installation", "APK_VERIFICATION_FAILED", error);
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getContext().getPackageManager().canRequestPackageInstalls()) {
            call.reject("Allow X GROWTH OS to install APK updates in Android settings", "INSTALL_PERMISSION_REQUIRED");
            return;
        }
        try {
            Uri apkUri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
            Intent intent = new Intent(Intent.ACTION_INSTALL_PACKAGE);
            intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.putExtra(Intent.EXTRA_RETURN_RESULT, true);
            startActivityForResult(call, intent, "installerResult");
        } catch (Exception error) {
            synchronized (this) { discardVerifiedApkLocked(); }
            call.reject("Android package installer could not be opened", "INSTALL_LAUNCH_FAILED", error);
        }
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getContext().getPackageManager().canRequestPackageInstalls()) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }
        try {
            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            startActivityForResult(call, intent, "permissionSettingsResult");
        } catch (Exception error) {
            call.reject("Could not open Android installation permission settings", "SETTINGS_LAUNCH_FAILED", error);
        }
    }

    @ActivityCallback
    private void permissionSettingsResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject value = new JSObject();
        value.put("granted", Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getContext().getPackageManager().canRequestPackageInstalls());
        call.resolve(value);
    }

    @ActivityCallback
    private void installerResult(PluginCall call, ActivityResult result) {
        synchronized (this) { discardVerifiedApkLocked(); }
        if (call == null) return;
        JSObject value = new JSObject();
        value.put("status", ApkArtifactVerifier.installerResultWasAccepted(result.getResultCode(), Activity.RESULT_OK) ? "installer-opened" : "cancelled");
        call.resolve(value);
    }

    @PluginMethod
    public void discardVerifiedApk(PluginCall call) {
        synchronized (this) { discardVerifiedApkLocked(); }
        call.resolve();
    }

    private File downloadToCache(String downloadUrl, String version, DownloadCancellation cancellation) throws Exception {
        File folder = new File(getContext().getCacheDir(), "updates");
        if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("Could not create temporary APK storage");
        long available = new android.os.StatFs(folder.getAbsolutePath()).getAvailableBytes();
        if (available < 32L * 1024L * 1024L) throw new InsufficientStorageException();
        File file = File.createTempFile("xgos-" + version.replace('.', '-') + "-", ".apk", folder);
        URL current = new URL(downloadUrl);
        HttpURLConnection connection = null;
        try {
            for (int redirects = 0; redirects <= 5; redirects++) {
                cancellation.throwIfRequested();
                requireAllowedDownloadHost(current);
                connection = (HttpURLConnection) current.openConnection();
                activeConnection = connection;
                connection.setUseCaches(false);
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(15000);
                connection.setReadTimeout(20000);
                connection.setRequestMethod("GET");
                int status = connection.getResponseCode();
                if (status >= 300 && status < 400) {
                    String location = connection.getHeaderField("Location");
                    connection.disconnect();
                    if (location == null || redirects == 5) throw new IOException("Too many or invalid APK download redirects");
                    current = new URL(current, location);
                    continue;
                }
                if (status != HttpURLConnection.HTTP_OK) throw new IOException("Official GitHub release asset returned HTTP " + status);
                long length = connection.getContentLength();
                if (length > MAX_APK_BYTES) throw new IOException("APK exceeds the supported download size");
                if (length > 0 && new StatFs(folder.getAbsolutePath()).getAvailableBytes() < length + 16L * 1024L * 1024L) {
                    throw new InsufficientStorageException();
                }
                try (InputStream input = connection.getInputStream(); FileOutputStream output = new FileOutputStream(file)) {
                    byte[] buffer = new byte[64 * 1024];
                    long written = 0;
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        cancellation.throwIfRequested();
                        written += count;
                        if (written > MAX_APK_BYTES || new StatFs(folder.getAbsolutePath()).getAvailableBytes() < 1024L * 1024L) {
                            throw new InsufficientStorageException();
                        }
                        output.write(buffer, 0, count);
                    }
                    output.getFD().sync();
                }
                cancellation.throwIfRequested();
                return file;
            }
            throw new IOException("APK download redirect limit exceeded");
        } catch (Exception error) {
            file.delete();
            if (cancellation.isRequested()) throw new DownloadCancellation.DownloadCancelledException();
            throw error;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void verifyOfficialReleaseMetadata(String version, String downloadUrl, String checksum, DownloadCancellation cancellation) throws Exception {
        URL api = new URL("https://api.github.com/repos/rubeshp21-create/x-growth-os/releases/latest");
        HttpURLConnection connection = (HttpURLConnection) api.openConnection();
        activeConnection = connection;
        connection.setUseCaches(false);
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(20000);
        connection.setRequestProperty("Accept", "application/vnd.github+json");
        try {
            cancellation.throwIfRequested();
            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) throw new SecurityException("Official stable release metadata is unavailable");
            byte[] bytes;
            try (InputStream input = connection.getInputStream(); java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    cancellation.throwIfRequested();
                    if (output.size() + count > 512 * 1024) throw new SecurityException("Release metadata is too large to validate");
                    output.write(buffer, 0, count);
                }
                bytes = output.toByteArray();
            }
            JSONObject release = new JSONObject(new String(bytes, java.nio.charset.StandardCharsets.UTF_8));
            String tag = "v" + version;
            String apkAsset = "x-growth-os-v" + version + ".apk";
            String expectedPage = "https://github.com/rubeshp21-create/x-growth-os/releases/tag/" + tag;
            if (release.optBoolean("draft", true) || release.optBoolean("prerelease", true)
                || !tag.equals(release.optString("tag_name")) || !expectedPage.equals(release.optString("html_url"))) {
                throw new SecurityException("GitHub latest release is not the requested official stable release");
            }
            String body = release.optString("body", "");
            java.util.regex.Matcher marker = java.util.regex.Pattern
                .compile("<!--\\s*XGOS_MAJOR_RELEASE\\s*(\\{[\\s\\S]*?})\\s*-->")
                .matcher(body);
            if (!marker.find()) throw new SecurityException("Release is missing approved major-version metadata");
            JSONObject metadata = new JSONObject(marker.group(1));
            String certDigest = metadata.optString("signingCertificateSha256").toLowerCase(Locale.ROOT);
            if (metadata.optInt("schema", -1) != 1 || !"stable".equals(metadata.optString("channel"))
                || !metadata.optBoolean("approvedMajor", false) || !version.equals(metadata.optString("version"))
                || !EXPECTED_PACKAGE.equals(metadata.optString("packageId")) || !apkAsset.equals(metadata.optString("apkAsset"))
                || !validChecksum(metadata.optString("sha256")) || !checksum.equalsIgnoreCase(metadata.optString("sha256"))
                || !validChecksum(certDigest)) {
                throw new SecurityException("Release approval metadata does not match the requested APK");
            }
            boolean assetFound = false;
            JSONArray assets = release.optJSONArray("assets");
            if (assets != null) {
                for (int index = 0; index < assets.length(); index++) {
                    JSONObject asset = assets.optJSONObject(index);
                    if (asset != null && apkAsset.equals(asset.optString("name")) && "uploaded".equals(asset.optString("state"))
                        && downloadUrl.equals(asset.optString("browser_download_url"))) assetFound = true;
                }
            }
            if (!assetFound) throw new SecurityException("APK is not an uploaded asset of the approved release");

            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? PackageManager.GET_SIGNING_CERTIFICATES
                : PackageManager.GET_SIGNATURES;
            Set<String> installedSigners = signerDigests(getPackageInfo(getContext().getPackageManager(), getContext().getPackageName(), flags));
            if (installedSigners.size() != 1 || !installedSigners.contains(certDigest)) {
                throw new SecurityException("Release certificate does not match the installed application");
            }
        } finally {
            connection.disconnect();
            activeConnection = null;
        }
    }

    private void verifyDownloadedApk(File apk, String requestedVersion, String expectedChecksum) throws Exception {
        PackageManager manager = getContext().getPackageManager();
        int signingFlag = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            ? PackageManager.GET_SIGNING_CERTIFICATES
            : PackageManager.GET_SIGNATURES;
        PackageInfo installed = getPackageInfo(manager, getContext().getPackageName(), signingFlag);
        PackageInfo archived = manager.getPackageArchiveInfo(apk.getAbsolutePath(), signingFlag);
        if (archived == null) throw new SecurityException("Downloaded file is not a readable Android APK");
        ApkArtifactVerifier.verify(
            EXPECTED_PACKAGE,
            archived.packageName,
            requestedVersion,
            archived.versionName,
            versionCode(installed),
            versionCode(archived),
            expectedChecksum,
            ApkArtifactVerifier.sha256(apk),
            signerDigests(installed),
            signerDigests(archived)
        );
    }

    @SuppressWarnings("deprecation")
    private PackageInfo getPackageInfo(PackageManager manager, String packageName, int flags) throws PackageManager.NameNotFoundException {
        return manager.getPackageInfo(packageName, flags);
    }

    @SuppressWarnings("deprecation")
    private Set<String> signerDigests(PackageInfo info) throws Exception {
        Set<String> result = new HashSet<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && info.signingInfo != null) {
            android.content.pm.Signature[] signatures = info.signingInfo.getApkContentsSigners();
            if (signatures != null) for (android.content.pm.Signature signature : signatures) result.add(certificateDigest(signature));
        } else if (info.signatures != null) {
            for (android.content.pm.Signature signature : info.signatures) result.add(certificateDigest(signature));
        }
        return result;
    }

    private String certificateDigest(android.content.pm.Signature signature) throws Exception {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(signature.toByteArray());
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte value : digest) hex.append(String.format(Locale.ROOT, "%02x", value & 0xff));
            return hex.toString();
        } catch (java.security.NoSuchAlgorithmException error) {
            throw new IllegalStateException("SHA-256 is unavailable", error);
        }
    }

    private long versionCode(PackageInfo info) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? info.getLongVersionCode() : info.versionCode;
    }

    private boolean validVersion(String version) {
        return version != null && version.matches("(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)");
    }

    private boolean isMajorUpgrade(String installed, String candidate) {
        if (!validVersion(installed) || !validVersion(candidate)) return false;
        try {
            return Integer.parseInt(candidate.substring(0, candidate.indexOf('.')))
                > Integer.parseInt(installed.substring(0, installed.indexOf('.')));
        } catch (NumberFormatException error) {
            return false;
        }
    }

    private boolean validChecksum(String checksum) {
        return checksum != null && checksum.matches("(?i)[a-f0-9]{64}");
    }

    private boolean isExactOfficialAsset(String url, String version) {
        String expected = RELEASE_BASE + "v" + version + "/x-growth-os-v" + version + ".apk";
        return expected.equals(url);
    }

    private void requireAllowedDownloadHost(URL url) throws SecurityException {
        String host = url.getHost().toLowerCase(Locale.ROOT);
        boolean allowed = "https".equalsIgnoreCase(url.getProtocol()) && url.getUserInfo() == null
            && ("github.com".equals(host) || "release-assets.githubusercontent.com".equals(host) || "objects.githubusercontent.com".equals(host));
        if (!allowed) throw new SecurityException("APK download redirected outside official GitHub release hosts");
    }

    private void discardVerifiedApkLocked() {
        if (verifiedApk != null) verifiedApk.delete();
        verifiedApk = null;
        verifiedVersion = null;
        verifiedChecksum = null;
    }

    private void pruneOldTemporaryApks() {
        File folder = new File(getContext().getCacheDir(), "updates");
        File[] files = folder.listFiles();
        if (files == null) return;
        long olderThan = System.currentTimeMillis() - 24L * 60L * 60L * 1000L;
        for (File file : files) if (file.isFile() && file.lastModified() < olderThan) file.delete();
    }

    private static final class InsufficientStorageException extends IOException {
        private static final long serialVersionUID = 1L;
    }
}

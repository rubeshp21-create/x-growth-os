package os.xgrowth.app;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.Set;
import java.util.HashSet;

/** Pure verification rules shared by the native installer and Android unit tests. */
final class ApkArtifactVerifier {
    private ApkArtifactVerifier() {}

    static void verify(
        String expectedPackage,
        String actualPackage,
        String expectedVersion,
        String actualVersion,
        long installedVersionCode,
        long artifactVersionCode,
        String expectedSha256,
        String actualSha256,
        Set<String> installedSignerSha256,
        Set<String> artifactSignerSha256
    ) {
        if (!expectedPackage.equals(actualPackage)) throw new SecurityException("APK package ID does not match this application");
        if (!expectedVersion.equals(actualVersion)) throw new SecurityException("APK version does not match the approved release");
        if (artifactVersionCode <= installedVersionCode) throw new SecurityException("APK version code is not newer than the installed version");
        if (!constantTimeHexEquals(expectedSha256, actualSha256)) throw new SecurityException("APK SHA-256 checksum mismatch");
        if (installedSignerSha256 == null || artifactSignerSha256 == null || installedSignerSha256.isEmpty()
            || !normalize(installedSignerSha256).equals(normalize(artifactSignerSha256))) {
            throw new SecurityException("APK signing certificate does not match the installed application");
        }
    }

    static String sha256(File file) throws IOException {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[64 * 1024];
            try (FileInputStream input = new FileInputStream(file)) {
                int count;
                while ((count = input.read(buffer)) >= 0) if (count > 0) digest.update(buffer, 0, count);
            }
            return toHex(digest.digest());
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException("SHA-256 is unavailable", error);
        }
    }

    static boolean constantTimeHexEquals(String expected, String actual) {
        if (expected == null || actual == null || !expected.matches("(?i)[a-f0-9]{64}") || !actual.matches("(?i)[a-f0-9]{64}")) return false;
        return MessageDigest.isEqual(expected.toLowerCase(Locale.ROOT).getBytes(java.nio.charset.StandardCharsets.US_ASCII),
            actual.toLowerCase(Locale.ROOT).getBytes(java.nio.charset.StandardCharsets.US_ASCII));
    }

    static boolean installerResultWasAccepted(int resultCode, int resultOk) {
        return resultCode == resultOk;
    }

    private static Set<String> normalize(Set<String> values) {
        Set<String> normalized = new HashSet<>();
        for (String value : values) normalized.add(value.toLowerCase(Locale.ROOT));
        return normalized;
    }

    private static String toHex(byte[] bytes) {
        StringBuilder hex = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) hex.append(String.format(Locale.ROOT, "%02x", value & 0xff));
        return hex.toString();
    }
}

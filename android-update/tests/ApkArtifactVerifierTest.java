package os.xgrowth.app;

import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Collections;
import java.util.Set;
import java.io.File;
import java.io.FileOutputStream;
import org.junit.Test;

public final class ApkArtifactVerifierTest {
    private static final String HASH = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    @Test
    public void acceptsExactPackageVersionChecksumAndSigner() {
        ApkArtifactVerifier.verify("os.xgrowth.app", "os.xgrowth.app", "2.0.0", "2.0.0", 1000000, 2000000,
            HASH, HASH, Set.of("certificate-sha256"), Set.of("certificate-sha256"));
    }

    @Test
    public void rejectsWrongPackageId() {
        assertThrows(SecurityException.class, () -> ApkArtifactVerifier.verify("os.xgrowth.app", "other.app", "2.0.0", "2.0.0",
            1000000, 2000000, HASH, HASH, Set.of("cert"), Set.of("cert")));
    }

    @Test
    public void rejectsChecksumMismatchAndMalformedChecksum() {
        assertThrows(SecurityException.class, () -> ApkArtifactVerifier.verify("os.xgrowth.app", "os.xgrowth.app", "2.0.0", "2.0.0",
            1000000, 2000000, HASH, HASH.substring(1) + "0", Set.of("cert"), Set.of("cert")));
        assertThrows(SecurityException.class, () -> ApkArtifactVerifier.verify("os.xgrowth.app", "os.xgrowth.app", "2.0.0", "2.0.0",
            1000000, 2000000, "not-a-sha256", HASH, Set.of("cert"), Set.of("cert")));
    }

    @Test
    public void computesSha256FromTheDownloadedArtifact() throws Exception {
        File artifact = File.createTempFile("xgos-verifier-test-", ".apk");
        try {
            try (FileOutputStream output = new FileOutputStream(artifact)) {
                output.write("abc".getBytes(java.nio.charset.StandardCharsets.UTF_8));
            }
            assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", ApkArtifactVerifier.sha256(artifact));
        } finally {
            artifact.delete();
        }
    }

    @Test
    public void rejectsSigningCertificateMismatchOrMissingSigners() {
        assertThrows(SecurityException.class, () -> ApkArtifactVerifier.verify("os.xgrowth.app", "os.xgrowth.app", "2.0.0", "2.0.0",
            1000000, 2000000, HASH, HASH, Set.of("installed-cert"), Set.of("different-cert")));
        assertThrows(SecurityException.class, () -> ApkArtifactVerifier.verify("os.xgrowth.app", "os.xgrowth.app", "2.0.0", "2.0.0",
            1000000, 2000000, HASH, HASH, Collections.emptySet(), Set.of("different-cert")));
    }

    @Test
    public void rejectsWrongOrNonIncreasingVersion() {
        assertThrows(SecurityException.class, () -> ApkArtifactVerifier.verify("os.xgrowth.app", "os.xgrowth.app", "2.0.0", "2.1.0",
            1000000, 2000000, HASH, HASH, Set.of("cert"), Set.of("cert")));
        assertThrows(SecurityException.class, () -> ApkArtifactVerifier.verify("os.xgrowth.app", "os.xgrowth.app", "2.0.0", "2.0.0",
            2000000, 2000000, HASH, HASH, Set.of("cert"), Set.of("cert")));
    }

    @Test
    public void installerCancellationOrFailureIsNotReportedAsSuccess() {
        assertTrue(ApkArtifactVerifier.installerResultWasAccepted(-1, -1));
        assertFalse(ApkArtifactVerifier.installerResultWasAccepted(0, -1));
    }
}

import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;
import java.io.*;
import java.security.*;
import java.security.cert.X509Certificate;
import java.util.Collections;

@SuppressWarnings("deprecation")
public final class Sign {
    public static void main(String[] args) throws Exception {
        if (args.length == 1) {
            verify(new File(args[0]), null);
            return;
        }
        if (args.length == 2) {
            X509Certificate previous = verify(new File(args[0]), null);
            verify(new File(args[1]), previous);
            System.out.println("Upgrade certificate matches the previous APK.");
            return;
        }
        char[] password = System.getenv("FRONTIER_BUILD_PASS").toCharArray();
        KeyStore store = KeyStore.getInstance("PKCS12");
        try (FileInputStream in = new FileInputStream(args[0])) { store.load(in, password); }
        X509Certificate cert = (X509Certificate) store.getCertificate("frontier");
        PrivateKey key = (PrivateKey) store.getKey("frontier", password);
        ApkSigner.SignerConfig signing = new ApkSigner.SignerConfig.Builder(
            "frontier", key, Collections.singletonList(cert)).build();
        File input = new File(args[1]), output = new File(args[2]);
        new ApkSigner.Builder(Collections.singletonList(signing))
            .setInputApk(input).setOutputApk(output)
            .setMinSdkVersion(26)
            .setV1SigningEnabled(false).setV2SigningEnabled(true)
            .setV3SigningEnabled(true).setV4SigningEnabled(false)
            .build().sign();
        verify(output, cert);
    }

    private static X509Certificate verify(File output, X509Certificate expected) throws Exception {
        ApkVerifier.Result result = new ApkVerifier.Builder(output).setMinCheckedPlatformVersion(26).build().verify();
        if (!result.isVerified() || !result.isVerifiedUsingV2Scheme() ||
            !result.isVerifiedUsingV3Scheme() || result.getSignerCertificates().size() != 1) {
            throw new IllegalStateException("APK signature check failed " + result.getErrors());
        }
        X509Certificate cert = result.getSignerCertificates().get(0);
        if (expected != null && !expected.equals(cert))
            throw new IllegalStateException("Signing certificate does not match");
        StringBuilder fingerprint = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(cert.getEncoded()))
            fingerprint.append(String.format("%02x", b & 255));
        System.out.println("APK verified (v2, v3). Test certificate SHA-256 " + fingerprint);
        return cert;
    }
}

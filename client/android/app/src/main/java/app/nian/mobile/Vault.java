package app.nian.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Holds the 256-bit local data key that encrypts all app storage. The data key is wrapped with an
 * AES-256-GCM key that lives in the Android Keystore (hardware-backed where available) and never
 * leaves it.
 */
final class Vault {
    private static final String ALIAS = "nian_vault_v1";
    private static final String PREFS = "nian_vault";
    private static boolean writeFailed;

    private Vault() {}

    private static SecretKey wrappingKey(boolean create) throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(ALIAS)) return ((KeyStore.SecretKeyEntry) ks.getEntry(ALIAS, null)).getSecretKey();
        if (!create) throw new IllegalStateException("vault key unavailable");
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setRandomizedEncryptionRequired(true)
                .build());
        return g.generateKey();
    }

    static synchronized String dataKey(Context ctx) throws Exception {
        if (writeFailed) throw new IllegalStateException("could not save vault key");
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String sealed = p.getString("k", null);
        SecretKey wk = wrappingKey(sealed == null);
        if (sealed != null) {
            byte[] blob = Base64.decode(sealed, Base64.NO_WRAP);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, wk, new GCMParameterSpec(128, blob, 0, 12));
            byte[] key = c.doFinal(blob, 12, blob.length - 12);
            return encode(key);
        }
        byte[] key = new byte[32];
        try {
            new SecureRandom().nextBytes(key);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, wk);
            byte[] iv = c.getIV();
            byte[] ct = c.doFinal(key);
            byte[] blob = new byte[iv.length + ct.length];
            System.arraycopy(iv, 0, blob, 0, iv.length);
            System.arraycopy(ct, 0, blob, iv.length, ct.length);
            if (!p.edit().putString("k", Base64.encodeToString(blob, Base64.NO_WRAP)).commit()) {
                // A failed commit can still put the value in the process's preferences cache.
                writeFailed = true;
                throw new IllegalStateException("could not save vault key");
            }
            return encode(key);
        } finally {
            Arrays.fill(key, (byte) 0);
        }
    }

    private static String encode(byte[] key) {
        try {
            if (key.length != 32) throw new IllegalStateException("invalid vault key");
            return Base64.encodeToString(key, Base64.NO_WRAP | Base64.URL_SAFE | Base64.NO_PADDING);
        } finally {
            Arrays.fill(key, (byte) 0);
        }
    }
}

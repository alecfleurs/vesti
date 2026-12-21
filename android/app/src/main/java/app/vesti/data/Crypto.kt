package app.vesti.data

import android.util.Base64
import java.io.ByteArrayInputStream
import java.util.zip.GZIPInputStream
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/**
 * Same format as the site (scripts/lib/crypto.mjs): AES-256-GCM with a PBKDF2-SHA256 key,
 * file = [12-byte IV][ciphertext + 16-byte tag]; JSON files are gzipped before encryption, audio is not.
 */
object Crypto {
    fun deriveKey(password: String, saltB64: String, iterations: Int): ByteArray {
        val spec = PBEKeySpec(password.toCharArray(), Base64.decode(saltB64, Base64.DEFAULT), iterations, 256)
        return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
    }

    fun decrypt(key: ByteArray, data: ByteArray): ByteArray {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, data, 0, 12))
        return cipher.doFinal(data, 12, data.size - 12)
    }

    fun decryptJson(key: ByteArray, data: ByteArray): String =
        GZIPInputStream(ByteArrayInputStream(decrypt(key, data))).use { it.readBytes() }.toString(Charsets.UTF_8)
}

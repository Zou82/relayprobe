package com.relayprobe.desktop

import android.app.Activity
import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@InvokeArg
class CredentialArgs {
    lateinit var reference: String
    var secret: String? = null
}

@TauriPlugin
class VaultPlugin(activity: Activity) : Plugin(activity) {
    private val preferences = activity.applicationContext.getSharedPreferences("relayprobe-vault", Context.MODE_PRIVATE)
    private val alias = "relayprobe.credentials.v1"

    private fun key(create: Boolean): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val current = store.getKey(alias, null) as? SecretKey
        if (current != null) return current
        check(create)
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build())
        return generator.generateKey()
    }

    private fun perform(invoke: Invoke, operation: (CredentialArgs) -> JSObject) {
        try {
            val args = invoke.parseArgs(CredentialArgs::class.java)
            require(UUID.fromString(args.reference).toString() == args.reference)
            invoke.resolve(operation(args))
        } catch (_: Exception) {
            invoke.reject("credential_unavailable")
        }
    }

    @Command
    fun readCredential(invoke: Invoke) = perform(invoke) { args ->
        val stored = preferences.getString(args.reference, null)
        JSObject().apply {
            if (stored != null) {
                val bytes = Base64.decode(stored, Base64.NO_WRAP)
                require(bytes.size >= 28)
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
                cipher.updateAAD(args.reference.toByteArray(Charsets.UTF_8))
                put("secret", cipher.doFinal(bytes, 12, bytes.size - 12).toString(Charsets.UTF_8))
            }
        }
    }

    @Command
    fun writeCredential(invoke: Invoke) = perform(invoke) { args ->
        val secret = requireNotNull(args.secret)
        require(secret.length in 1..2048 && secret.all { it in '!'..'~' })
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key(true))
        require(cipher.iv.size == 12)
        cipher.updateAAD(args.reference.toByteArray(Charsets.UTF_8))
        val encrypted = cipher.iv + cipher.doFinal(secret.toByteArray(Charsets.UTF_8))
        check(preferences.edit().putString(args.reference, Base64.encodeToString(encrypted, Base64.NO_WRAP)).commit())
        JSObject()
    }

    @Command
    fun removeCredential(invoke: Invoke) = perform(invoke) { args ->
        check(preferences.edit().remove(args.reference).commit())
        JSObject()
    }
}

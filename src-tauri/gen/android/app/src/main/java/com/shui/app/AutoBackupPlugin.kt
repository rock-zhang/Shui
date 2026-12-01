package com.shui.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import androidx.activity.result.ActivityResult
import androidx.documentfile.provider.DocumentFile
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

@InvokeArg
internal class SaveSecretArgs {
    lateinit var passphrase: String
}

@InvokeArg
internal class WriteBackupArgs {
    lateinit var plaintext: String
}

@InvokeArg
internal class ReadBackupArgs {
    lateinit var name: String
    lateinit var passphrase: String
}

@InvokeArg
internal class BackupNameArgs {
    lateinit var name: String
}

@InvokeArg
internal class DecryptPathArgs {
    lateinit var path: String
    lateinit var passphrase: String
}

/**
 * Android 加密自动备份的原生出口。
 *
 * 分工：
 *  - Kotlin：SAF 目录选择、持久化授权、Android Keystore 保存派生密钥、AES-GCM 加解密、文件读写与轮转。
 *  - Rust：决定备份内容（饮水记录）、节流、把解密后的字节交给现有导入校验/合并逻辑。
 *
 * 加密口径：
 *  - 用户设置恢复口令，PBKDF2-HMAC-SHA256 派生 256 位密钥，每个安装一份随机 salt。
 *  - 派生密钥用 Android Keystore 的 AES 密钥包裹后存 SharedPreferences，绝不落明文口令。
 *  - 每个文件独立随机 nonce，AES-256-GCM 认证加密；口令错误时 GCM 校验失败。
 */
@TauriPlugin
class AutoBackupPlugin(private val activity: Activity) : Plugin(activity) {

    private companion object {
        const val TAG = "ShuiAutoBackup"
        const val PREFS = "shui_auto_backup"
        const val KEY_FOLDER = "folder_uri"
        const val KEY_SALT = "salt"
        const val KEY_WRAPPED = "wrapped_key"
        const val KEY_WRAP_IV = "wrapped_iv"
        const val KEYSTORE = "AndroidKeyStore"
        const val KEY_ALIAS = "shui_auto_backup_key"
        const val ITERATIONS = 210_000
        const val SALT_BYTES = 16
        const val KEEP_FILES = 10
        const val EXTENSION = ".shui"
        const val FORMAT = "shui-auto-backup"
        const val VERSION = 1
        const val MAX_FILE_BYTES = 32L * 1024 * 1024
        val AAD: ByteArray = "shui-auto-backup:1".toByteArray(Charsets.UTF_8)
    }

    private val prefs by lazy {
        activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    }

    // ------------------------------------------------------------------
    // 目录
    // ------------------------------------------------------------------

    @Command
    fun pickFolder(invoke: Invoke) {
        try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
                addFlags(
                    Intent.FLAG_GRANT_READ_URI_PERMISSION or
                        Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                        Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                )
            }
            startActivityForResult(invoke, intent, "folderPickerResult")
        } catch (error: Throwable) {
            Log.w(TAG, "无法打开目录选择器：${error.message}")
            invoke.reject("folder_picker_unavailable")
        }
    }

    @ActivityCallback
    fun folderPickerResult(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK) {
            invoke.reject("folder_cancelled")
            return
        }
        val uri = result.data?.data
        if (uri == null) {
            invoke.reject("folder_cancelled")
            return
        }
        try {
            activity.contentResolver.takePersistableUriPermission(
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            )
        } catch (error: SecurityException) {
            // 少数 ROM 不允许持久化授权；本次仍可用，下次冷启动需要重新选择。
            Log.w(TAG, "目录授权无法持久化：${error.message}")
        }
        prefs.edit().putString(KEY_FOLDER, uri.toString()).apply()
        invoke.resolve(folderInfo(uri))
    }

    @Command
    fun folderStatus(invoke: Invoke) {
        invoke.resolve(folderInfo(savedFolderUri()))
    }

    private fun savedFolderUri(): Uri? =
        prefs.getString(KEY_FOLDER, null)?.let { runCatching { Uri.parse(it) }.getOrNull() }

    private fun folderInfo(uri: Uri?): JSObject {
        val tree = uri?.let { runCatching { DocumentFile.fromTreeUri(activity, it) }.getOrNull() }
        val available = runCatching {
            tree != null && tree.exists() && tree.canWrite()
        }.getOrDefault(false)
        val name = when {
            tree?.name != null -> tree.name!!
            uri != null -> runCatching {
                DocumentsContract.getTreeDocumentId(uri).substringAfterLast(':')
            }.getOrNull().orEmpty()
            else -> ""
        }
        return JSObject().apply {
            put("name", name)
            put("available", available)
            put("uri", uri?.toString() ?: "")
        }
    }

    private fun tree(): DocumentFile? {
        val uri = savedFolderUri() ?: return null
        val tree = runCatching { DocumentFile.fromTreeUri(activity, uri) }.getOrNull() ?: return null
        return if (runCatching { tree.exists() && tree.canWrite() }.getOrDefault(false)) tree else null
    }

    // ------------------------------------------------------------------
    // 恢复口令
    // ------------------------------------------------------------------

    @Command
    fun saveSecret(invoke: Invoke) {
        val args = invoke.parseArgs(SaveSecretArgs::class.java)
        if (args.passphrase.codePointCount(0, args.passphrase.length) < 8) {
            invoke.reject("passphrase_too_short")
            return
        }
        try {
            val salt = ByteArray(SALT_BYTES).also { SecureRandom().nextBytes(it) }
            val key = deriveKey(args.passphrase, salt, ITERATIONS)
            val (wrapped, iv) = wrap(key.encoded)
            prefs.edit()
                .putString(KEY_SALT, encode(salt))
                .putString(KEY_WRAPPED, encode(wrapped))
                .putString(KEY_WRAP_IV, encode(iv))
                .apply()
            invoke.resolve()
        } catch (error: Throwable) {
            Log.w(TAG, "保存恢复口令失败：${error.message}")
            invoke.reject("secret_unavailable")
        }
    }

    @Command
    fun clearSecret(invoke: Invoke) {
        prefs.edit()
            .remove(KEY_SALT)
            .remove(KEY_WRAPPED)
            .remove(KEY_WRAP_IV)
            .apply()
        invoke.resolve()
    }

    @Command
    fun hasSecret(invoke: Invoke) {
        val ready = prefs.contains(KEY_SALT) && prefs.contains(KEY_WRAPPED) && prefs.contains(KEY_WRAP_IV)
        invoke.resolve(JSObject().apply { put("ready", ready) })
    }

    // ------------------------------------------------------------------
    // 文件读写
    // ------------------------------------------------------------------

    @Command
    fun writeBackup(invoke: Invoke) {
        val args = invoke.parseArgs(WriteBackupArgs::class.java)
        try {
            val salt = loadSalt() ?: run {
                invoke.reject("no_passphrase")
                return
            }
            val key = loadStoredKey() ?: run {
                invoke.reject("no_passphrase")
                return
            }
            val plaintext = decode(args.plaintext)
            val envelope = encryptEnvelope(plaintext, key, salt)
            val name = "shui-auto-${SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(Date())}$EXTENSION"
            val file = createFile(name) ?: run {
                invoke.reject("folder_unavailable")
                return
            }
            writeFile(file, envelope)
            prune()
            invoke.resolve(JSObject().apply { put("name", file.name ?: name) })
        } catch (error: Throwable) {
            Log.w(TAG, "写入备份失败：${error.message}")
            invoke.reject("backup_write_failed")
        }
    }

    @Command
    fun listBackups(invoke: Invoke) {
        try {
            val files = backupFiles()
            val array = JSArray()
            for (file in files) {
                val name = file.name ?: continue
                array.put(
                    JSObject().apply {
                        put("name", name)
                        put("size", file.length())
                        put("modifiedAt", file.lastModified())
                    }
                )
            }
            invoke.resolve(JSObject().apply { put("files", array) })
        } catch (error: Throwable) {
            Log.w(TAG, "读取备份列表失败：${error.message}")
            invoke.reject("folder_unavailable")
        }
    }

    @Command
    fun readBackup(invoke: Invoke) {
        val args = invoke.parseArgs(ReadBackupArgs::class.java)
        if (!isSafeName(args.name)) {
            invoke.reject("backup_missing")
            return
        }
        try {
            val file = backupFiles().firstOrNull { it.name == args.name } ?: run {
                invoke.reject("backup_missing")
                return
            }
            if (file.length() > MAX_FILE_BYTES) {
                invoke.reject("backup_invalid")
                return
            }
            val bytes = readFile(file) ?: run {
                invoke.reject("backup_unreadable")
                return
            }
            val plaintext = try {
                decryptEnvelopeBytes(bytes, args.passphrase)
            } catch (error: BackupFormatError) {
                invoke.reject("backup_invalid")
                return
            } catch (error: Throwable) {
                // GCM 认证失败统一当作口令错误，不区分文件损坏，避免泄露信息。
                invoke.reject("wrong_passphrase")
                return
            }
            invoke.resolve(JSObject().apply { put("plaintext", encode(plaintext)) })
        } catch (error: Throwable) {
            Log.w(TAG, "读取备份失败：${error.message}")
            invoke.reject("backup_unreadable")
        }
    }

    /**
     * 解密任意一份经系统文件选择器拿到的加密备份。
     *
     * [readBackup] 只能读自动备份目录里的文件（换机或目录授权丢失就读不到），
     * 这里认路径，所以微信、网盘、电脑传过来的 .shui 同样能恢复——
     * 密钥靠口令现推，不依赖本机暂存的那份派生密钥。
     */
    @Command
    fun decryptBackupPath(invoke: Invoke) {
        val args = invoke.parseArgs(DecryptPathArgs::class.java)
        val bytes = try {
            val imports = File(activity.cacheDir, "imports").canonicalFile
            val target = File(args.path).canonicalFile
            // 只解密应用自己复制到缓存目录的副本，避免被当成任意文件读取器。
            val outside = !target.path.startsWith(imports.path + File.separator)
            if (outside || !target.isFile || target.length() > MAX_FILE_BYTES) {
                invoke.reject("backup_invalid")
                return
            }
            target.readBytes()
        } catch (error: Throwable) {
            Log.w(TAG, "读取待解密备份失败：${error.message}")
            invoke.reject("backup_invalid")
            return
        }
        val plaintext = try {
            decryptEnvelopeBytes(bytes, args.passphrase)
        } catch (error: BackupFormatError) {
            invoke.reject("backup_invalid")
            return
        } catch (error: Throwable) {
            // 与 readBackup 一致：GCM 认证失败一律当作口令错误，不区分文件损坏。
            invoke.reject("wrong_passphrase")
            return
        }
        invoke.resolve(JSObject().apply { put("plaintext", encode(plaintext)) })
    }

    @Command
    fun deleteBackup(invoke: Invoke) {
        val args = invoke.parseArgs(BackupNameArgs::class.java)
        if (!isSafeName(args.name)) {
            invoke.reject("backup_missing")
            return
        }
        try {
            val file = backupFiles().firstOrNull { it.name == args.name } ?: run {
                invoke.reject("backup_missing")
                return
            }
            file.delete()
            invoke.resolve()
        } catch (error: Throwable) {
            Log.w(TAG, "删除备份失败：${error.message}")
            invoke.reject("backup_delete_failed")
        }
    }

    private fun createFile(name: String): DocumentFile? {
        val parent = tree() ?: return null
        val created = parent.createFile("application/octet-stream", name) ?: return null
        if (created.name != name) {
            // 部分文件提供方会按 MIME 追加后缀，改名回我们可识别的格式。
            created.renameTo(name)
        }
        return created
    }

    private fun writeFile(file: DocumentFile, bytes: ByteArray) {
        activity.contentResolver.openOutputStream(file.uri, "wt")?.use { it.write(bytes) }
            ?: throw IllegalStateException("openOutputStream returned null")
    }

    private fun readFile(file: DocumentFile): ByteArray? =
        activity.contentResolver.openInputStream(file.uri)?.use { it.readBytes() }

    private fun backupFiles(): List<DocumentFile> {
        val parent = tree() ?: return emptyList()
        return parent.listFiles()
            .filter { it.isFile && it.name?.let(::isSafeName) == true }
            .sortedByDescending { it.lastModified() }
    }

    private fun prune() {
        backupFiles().drop(KEEP_FILES).forEach { file ->
            runCatching { file.delete() }
        }
    }

    private fun isSafeName(name: String): Boolean =
        name.length <= 64 &&
            name.startsWith("shui-auto-") &&
            name.endsWith(EXTENSION) &&
            !name.contains('/') &&
            !name.contains('\\')

    // ------------------------------------------------------------------
    // 加解密
    // ------------------------------------------------------------------

    /** 信封结构不合法：不是 .shui、版本不认识，或字段缺失。 */
    private class BackupFormatError : Exception()

    /**
     * 解一份加密信封。
     *
     * 信封自带 salt / nonce / iterations，密钥完全由口令推导——Keystore 只负责
     * 在本机暂存派生结果，不参与解密，因此同一份 .shui 换台设备输对口径令就能解。
     */
    private fun decryptEnvelopeBytes(bytes: ByteArray, passphrase: String): ByteArray {
        val envelope = try {
            JSONObject(String(bytes, Charsets.UTF_8))
        } catch (error: Throwable) {
            throw BackupFormatError()
        }
        if (envelope.optString("format") != FORMAT || envelope.optInt("version") != VERSION) {
            throw BackupFormatError()
        }
        val salt: ByteArray
        val nonce: ByteArray
        val ciphertext: ByteArray
        val iterations: Int
        try {
            salt = decode(envelope.getString("salt"))
            nonce = decode(envelope.getString("nonce"))
            ciphertext = decode(envelope.getString("data"))
            iterations = envelope.optInt("iterations", ITERATIONS).coerceIn(100_000, 600_000)
        } catch (error: Throwable) {
            throw BackupFormatError()
        }
        val key = deriveKey(passphrase, salt, iterations)
        return decryptEnvelope(ciphertext, nonce, key)
    }

    private fun encryptEnvelope(plaintext: ByteArray, key: SecretKey, salt: ByteArray): ByteArray {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key)
        cipher.updateAAD(AAD)
        val ciphertext = cipher.doFinal(plaintext)
        val envelope = JSONObject()
            .put("format", FORMAT)
            .put("version", VERSION)
            .put("kdf", "PBKDF2-HMAC-SHA256")
            .put("iterations", ITERATIONS)
            .put("salt", encode(salt))
            .put("nonce", encode(cipher.iv))
            .put("data", encode(ciphertext))
        return envelope.toString().toByteArray(Charsets.UTF_8)
    }

    private fun decryptEnvelope(ciphertext: ByteArray, nonce: ByteArray, key: SecretKey): ByteArray {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, nonce))
        cipher.updateAAD(AAD)
        return cipher.doFinal(ciphertext)
    }

    private fun deriveKey(passphrase: String, salt: ByteArray, iterations: Int): SecretKey {
        val spec = PBEKeySpec(passphrase.toCharArray(), salt, iterations, 256)
        try {
            val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
            return SecretKeySpec(factory.generateSecret(spec).encoded, "AES")
        } finally {
            spec.clearPassword()
        }
    }

    private fun loadSalt(): ByteArray? =
        prefs.getString(KEY_SALT, null)?.let { runCatching { decode(it) }.getOrNull() }

    private fun loadStoredKey(): SecretKey? {
        val wrapped = prefs.getString(KEY_WRAPPED, null) ?: return null
        val iv = prefs.getString(KEY_WRAP_IV, null) ?: return null
        return try {
            SecretKeySpec(unwrap(decode(wrapped), decode(iv)), "AES")
        } catch (error: Throwable) {
            Log.w(TAG, "Keystore 解包密钥失败：${error.message}")
            null
        }
    }

    private fun keystoreKey(): SecretKey {
        val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        (store.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return generator.generateKey()
    }

    private fun wrap(plaintext: ByteArray): Pair<ByteArray, ByteArray> {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, keystoreKey())
        return cipher.doFinal(plaintext) to cipher.iv
    }

    private fun unwrap(ciphertext: ByteArray, iv: ByteArray): ByteArray {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, keystoreKey(), GCMParameterSpec(128, iv))
        return cipher.doFinal(ciphertext)
    }

    private fun encode(bytes: ByteArray): String = Base64.encodeToString(bytes, Base64.NO_WRAP)

    private fun decode(value: String): ByteArray = Base64.decode(value, Base64.NO_WRAP)
}

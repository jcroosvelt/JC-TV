package online.jcmultimedia.jc_church_app

import android.app.Activity
import android.content.Intent
import android.view.WindowManager
import com.ryanheise.audioservice.AudioServiceActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

// AudioServiceActivity : nécessaire à la lecture audio en arrière-plan (just_audio_background).
class MainActivity : AudioServiceActivity() {
    private var saveResult: MethodChannel.Result? = null
    private var saveBytes: ByteArray? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // « Enregistrer sous » (export CSV de la gestion) : le membre choisit l'emplacement, aucune permission de stockage.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "jctv/save").setMethodCallHandler { call, result ->
            // Écran toujours allumé pendant un direct vidéo.
            if (call.method == "keepScreenOn") {
                if (call.argument<Boolean>("on") == true) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                return@setMethodCallHandler result.success(null)
            }
            val bytes = call.argument<ByteArray>("bytes")
            val name = call.argument<String>("name")
            if (call.method != "save" || bytes == null || name == null) return@setMethodCallHandler result.notImplemented()
            if (saveResult != null) return@setMethodCallHandler result.error("busy", null, null)
            saveResult = result
            saveBytes = bytes
            startActivityForResult(
                Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("text/csv").putExtra(Intent.EXTRA_TITLE, name),
                SAVE_REQUEST,
            )
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != SAVE_REQUEST) return super.onActivityResult(requestCode, resultCode, data)
        val result = saveResult ?: return
        val bytes = saveBytes
        saveResult = null
        saveBytes = null
        val uri = data?.data
        if (resultCode != Activity.RESULT_OK || uri == null || bytes == null) return result.success(false)
        try {
            contentResolver.openOutputStream(uri)!!.use { it.write(bytes) }
            result.success(true)
        } catch (e: Exception) {
            result.error("write", null, null)
        }
    }

    private companion object { const val SAVE_REQUEST = 4711 }
}

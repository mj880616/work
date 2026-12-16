package kr.or.kptu.work

import android.content.Context
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.webkit.WebView
import androidx.core.view.inputmethod.EditorInfoCompat
import androidx.core.view.inputmethod.InputConnectionCompat
import androidx.core.view.inputmethod.InputContentInfoCompat

/**
 * 요청 3639 ①: 앱 웹 화면. 글 칸에 입력할 때 키보드에 '그림도 받는다'(KeyboardImageRules.MIME_TYPES)를 밝히고, 키보드가 보낸 그림(클립보드 사진·그림 키보드)을
 * onKeyboardImage에 넘긴다(받았으면 true). 그 밖의 입력은 WebView 그대로.
 */
class AppWebView(context: Context) : WebView(context) {
    var onKeyboardImage: ((InputContentInfoCompat, Int) -> Boolean)? = null

    override fun onCreateInputConnection(outAttrs: EditorInfo): InputConnection? {
        val ic = super.onCreateInputConnection(outAttrs) ?: return null
        val take = onKeyboardImage ?: return ic
        val had = EditorInfoCompat.getContentMimeTypes(outAttrs)
        EditorInfoCompat.setContentMimeTypes(outAttrs, (had.toList() + KeyboardImageRules.MIME_TYPES).distinct().toTypedArray())
        return InputConnectionCompat.createWrapper(ic, outAttrs) { info, flags, _ -> take(info, flags) }
    }
}

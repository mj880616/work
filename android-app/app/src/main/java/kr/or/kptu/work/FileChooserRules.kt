package kr.or.kptu.work

/**
 * 폰 앱 파일 고르기(요청 #4304): 사진을 받는 칸이면 [카메라 촬영]을 함께 띄운다. 형식 판정만 여기(단위 시험 가능).
 * 사진 칸 = 받는 형식이 비어 있거나, 적힌 형식이 모두 image/ 계열 계열(확장자 .jpg 등 포함). 그 밖(pdf·문서 등)은 지금 그대로 파일 고르기만.
 */
object FileChooserRules {
    private val imageExts = setOf(".jpg", ".jpeg", ".png", ".gif", ".webp", ".heic", ".heif", ".bmp")

    fun isImageRequest(acceptTypes: Array<String>?): Boolean {
        val types = acceptTypes.orEmpty()
            .flatMap { it.split(',') }
            .map { it.trim().lowercase() }
            .filter { it.isNotEmpty() }
        if (types.isEmpty()) return true
        return types.all { it.startsWith("image/") || it in imageExts }
    }

    /** 카메라를 고르기 창에서 앞에 둘지: 칸에 capture 속성이 있을 때. */
    fun cameraFirst(captureEnabled: Boolean): Boolean = captureEnabled

    /** 임시 사진 파일 이름(앱 캐시 capture/ 안). 같은 이름이 겹치지 않게 시각을 쓴다. */
    fun captureFileName(nowMillis: Long): String = "capture-$nowMillis.jpg"
}

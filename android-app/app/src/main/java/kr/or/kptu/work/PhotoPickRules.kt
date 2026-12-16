package kr.or.kptu.work

/**
 * PHOTOPICK(요청 #4379 ②, 0.5.53): 웹 화면이 폰 앱의 사진 고르기 창(안드로이드 사진 선택기)을 열고, 고른 사진의 폰 사진 번호만 돌려받는 다리.
 *
 * - 웹(app/phone-photos.js pickPhotos)이 'photos:pick:{"max":n,"video":bool}'을 보낸다(max 1~PICK_MAX, video = 동영상도 고르게).
 * - 앱은 사진 선택기(ActivityResultContracts.PickMultipleVisualMedia)를 연다. 저장소 권한을 새로 묻지 않는다(선택기가 고른 사진만 잠깐 읽게 해 준다).
 * - 고른 사진마다 선택기 주소의 번호·이름·크기·찍은 시각으로 사진첩(PhoneMedia.all, 사진 메뉴 '폰 사진'과 같은 목록) 속 같은 사진을 찾아
 *   'photos:picked:{"ok","items":[사진 메뉴 목록과 같은 한 장 모양],"missing":n,"error"}'로 답한다.
 *   items의 id는 사진 메뉴 page가 주는 phoneId와 같은 체계(MediaStore 번호)라 웹은 기존 폰 사진 칸(element)으로 미리보기를 그린다.
 * - 사진 바이트는 웹·서버로 보내지 않는다. 사진첩에서 찾지 못한 사진(접근 허용이 '고른 사진만'인데 그 목록 밖, 클라우드 사진 등)은 missing 개수로만 알린다.
 * - error: ""(성공·그만둠) | "none"(사진 접근 허용 없음) | "busy"(이미 고르는 중) | "bad"(요청 모양 틀림) | "failed"(선택기를 못 엶·읽기 실패).
 *   사람이 아무것도 고르지 않고 닫으면 ok:true·items 빈 목록(cancel:true).
 */
object PhotoPickRules {
    /** 한 번에 고를 수 있는 장수. 선택기 등록 때 정하는 값이라 고정(웹이 더 적게 원하면 앞에서 자른다). */
    const val PICK_MAX = 30

    data class Pick(val max: Int, val video: Boolean)

    sealed class Message {
        data class Start(val pick: Pick) : Message()
        object Bad : Message()
    }

    /** 'photos:pick:' 말이 아니면 null, 모양이 틀리면 Bad. */
    fun message(data: String?): Message? {
        if (data == null || !data.startsWith("photos:pick:")) return null
        val o = MiniJson.obj(MiniJson.parse(data.substring("photos:pick:".length))) ?: return Message.Bad
        val rawMax = o["max"]
        val max = when (rawMax) {
            null -> PICK_MAX
            is Double -> if (rawMax % 1.0 == 0.0 && rawMax >= 1 && rawMax <= PICK_MAX) rawMax.toInt() else return Message.Bad
            else -> return Message.Bad
        }
        val video = when (val v = o["video"]) {
            null -> false
            is Boolean -> v
            else -> return Message.Bad
        }
        return Message.Start(Pick(max, video))
    }

    /** 선택기가 돌려준 한 장(주소와 그 주소로 읽은 이름·크기·찍은 시각). 읽지 못한 값은 빈 값·-1·0. */
    data class Picked(val uri: String, val name: String, val size: Long, val takenMs: Long)

    /**
     * 선택기·문서 주소에서 사진첩 번호 후보를 뽑는다(맞는지는 match가 이름·크기로 다시 본다).
     * - content://media/picker/0/com.android.providers.media.photopicker/media/1000000033 (사진 선택기, 폰 안 사진은 사진첩 번호)
     * - content://media/picker_get_content/0/…/media/123, content://media/external/images/media/123, …/video/media/123
     * - content://com.android.providers.media.documents/document/image%3A123 (선택기가 없는 옛 폰의 문서 고르기)
     */
    fun candidateId(uri: String): Long? {
        val m = Regex("^content://([^/?#]+)(/[^?#]*)").find(uri) ?: return null
        val authority = m.groupValues[1]
        val segs = m.groupValues[2].split('/').filter { it.isNotEmpty() }
        val last = segs.lastOrNull() ?: return null
        return when (authority) {
            "media" -> if (segs.size >= 2 && segs[segs.size - 2] == "media") number(last) else null
            "com.android.providers.media.documents" -> {
                val doc = java.net.URLDecoder.decode(last, "UTF-8")
                val parts = doc.split(':')
                if (parts.size == 2 && parts[0] in setOf("image", "video")) number(parts[1]) else null
            }
            else -> null
        }
    }

    private fun number(s: String): Long? = if (s.length in 1..18 && s.all { it in '0'..'9' }) s.toLongOrNull() else null

    /** 같은 사진으로 볼 찍은 시각 차이(초 단위 반올림·EXIF와 사진첩 차이). */
    private const val SAME_MS = 2000L

    /**
     * 사진첩 목록에서 고른 사진 찾기. 순서: 번호 후보가 있고 이름·크기 중 아는 값이 맞으면 그것(아는 값이 없으면 번호만으로) →
     * 이름·크기 모두 맞는 것 → 이름 + 찍은 시각 → 크기 + 찍은 시각. 여럿이면 찍은 시각이 가까운 것.
     */
    fun match(list: List<PhoneMediaRules.Media>, p: Picked): PhoneMediaRules.Media? {
        val nameEq = { m: PhoneMediaRules.Media -> p.name.isNotEmpty() && p.name.equals(m.name, ignoreCase = true) }
        val sizeEq = { m: PhoneMediaRules.Media -> p.size > 0 && m.size == p.size }
        val close = { m: PhoneMediaRules.Media -> p.takenMs > 0 && m.takenMs > 0 && kotlin.math.abs(m.takenMs - p.takenMs) <= SAME_MS }
        candidateId(p.uri)?.let { id ->
            list.firstOrNull { it.id == id }?.let { m ->
                val known = p.name.isNotEmpty() || p.size > 0
                if (!known || nameEq(m) || sizeEq(m)) return m
            }
        }
        val near = compareBy<PhoneMediaRules.Media> { if (p.takenMs > 0) kotlin.math.abs(it.takenMs - p.takenMs) else 0L }
        return list.filter { nameEq(it) && sizeEq(it) }.minWithOrNull(near)
            ?: list.filter { nameEq(it) && close(it) }.minWithOrNull(near)
            ?: list.filter { sizeEq(it) && close(it) }.minWithOrNull(near)
    }

    /** 고른 것 전부를 찾아 답 글로. 같은 사진을 두 번 찾으면 한 번만. 장수는 max까지. */
    fun answer(list: List<PhoneMediaRules.Media>, picked: List<Picked>, max: Int): String {
        val found = LinkedHashMap<Long, PhoneMediaRules.Media>()
        var missing = 0
        for (p in picked.take(max.coerceIn(1, PICK_MAX))) {
            val m = match(list, p)
            if (m == null) missing++ else found.putIfAbsent(m.id, m)
        }
        return pickedMessage(true, found.values.toList(), missing, cancel = picked.isEmpty())
    }

    fun pickedMessage(ok: Boolean, items: List<PhoneMediaRules.Media> = emptyList(), missing: Int = 0, error: String = "", cancel: Boolean = false): String {
        val sb = StringBuilder("photos:picked:{\"ok\":").append(ok)
        sb.append(",\"items\":[").append(items.joinToString(",", transform = PhoneMediaRules::itemJson)).append(']')
        sb.append(",\"missing\":").append(missing.coerceAtLeast(0))
        if (cancel) sb.append(",\"cancel\":true")
        sb.append(",\"error\":").append(ShellRules.jsonString(error.filter { it in 'a'..'z' }.take(20)))
        return sb.append('}').toString()
    }
}

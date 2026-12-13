package kr.or.kptu.work

/**
 * EDGRIP2(요청 #4326): 노트 편집기 줄 손잡이(화면 양쪽 끝)를 안드로이드 시스템 뒤로가기 제스처(가장자리 밀기)에서 빼 달라는 웹 화면의 요청을 읽는다.
 * - 웹2 화면이 앱 다리(KPTUAppShell, 허용 Origin 최상위 화면만)로 'gesture:l,t,r,b;l,t,r,b'(CSS px, 화면 왼쪽 위 기준)나 'gesture:clear'를 보낸다.
 * - 앱은 View.setSystemGestureExclusionRects(API 29)로 그 사각형 안의 가장자리 밀기를 시스템 제스처에서 뺀다. 웹 브라우저(앱이 아닌 곳)는 막을 수 없다.
 * - 웹 화면이 잘못돼도 큰 영역이 빠지지 않게 앱이 다시 거른다: 사각형 24개까지, 가장자리 80dp 안쪽에 닿는 것만, 폭 64dp까지, 한쪽 가장자리 세로 합 200dp까지(시스템 한도).
 * 안드로이드 API를 쓰지 않아 JVM 단위 시험으로 확인한다.
 */
object GestureRules {
    const val PREFIX = "gesture:"
    const val MAX_RECTS = 24
    /** 시스템이 가장자리마다 받아 주는 세로 합 한도(dp, API 29 문서). */
    const val MAX_EDGE_DP = 200
    const val MAX_WIDTH_DP = 64
    /** 사각형이 화면 왼쪽·오른쪽 끝에서 이만큼(dp) 안에 닿아야 한다. */
    const val EDGE_REACH_DP = 80

    data class Box(val left: Int, val top: Int, val right: Int, val bottom: Int)

    private val SEGMENT = Regex("-?\\d{1,5},-?\\d{1,5},-?\\d{1,5},-?\\d{1,5}")

    /** 'gesture:' 메시지가 아니면 null(다른 메시지). 'gesture:clear'나 쓸 만한 사각형이 없으면 빈 목록(= 모두 풀기). 값은 화면(뷰) 픽셀. */
    fun parse(data: String?, density: Float, viewWidth: Int, viewHeight: Int): List<Box>? {
        if (data == null || !data.startsWith(PREFIX)) return null
        val body = data.substring(PREFIX.length)
        if (body == "clear" || density <= 0f || viewWidth <= 0 || viewHeight <= 0) return emptyList()
        val edge = (EDGE_REACH_DP * density).toInt()
        val maxWidth = (MAX_WIDTH_DP * density).toInt()
        val maxEdgeHeight = (MAX_EDGE_DP * density).toInt()
        val boxes = body.split(';').take(MAX_RECTS).mapNotNull { seg ->
            if (!SEGMENT.matches(seg)) return@mapNotNull null
            val v = seg.split(',').map { (it.toInt() * density).toInt() }
            val box = Box(v[0].coerceIn(0, viewWidth), v[1].coerceIn(0, viewHeight), v[2].coerceIn(0, viewWidth), v[3].coerceIn(0, viewHeight))
            val w = box.right - box.left
            val reachesEdge = box.left < edge || box.right > viewWidth - edge
            if (w <= 0 || box.bottom <= box.top || w > maxWidth || !reachesEdge) null else box
        }.sortedBy { it.top }
        val used = intArrayOf(0, 0) // 왼쪽 가장자리·오른쪽 가장자리가 쓴 세로 합
        return boxes.filter { b ->
            val side = if ((b.left + b.right) / 2 < viewWidth / 2) 0 else 1
            val h = b.bottom - b.top
            if (used[side] + h > maxEdgeHeight) false else { used[side] += h; true }
        }
    }
}

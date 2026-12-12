package kr.or.kptu.work

/**
 * WIDGET-여러개 ①: 서버를 읽지 않는 위젯(빠른 쓰기 4×1, 한 칸 1×1)의 규칙. 안드로이드 API를 쓰지 않아 JVM 시험 대상이다.
 * - 칸을 누르면 앱 화면만 연다. 이 객체·위젯 그리기는 서버 요청을 하지 않는다.
 * - [할 일]·[노트]: APP-위젯빠른쓰기 — 웹2를 띄우지 않는 앱 자체 작은 입력 창(QuickWriteActivity, 설계 13절).
 *   위젯 로그인이 없거나 풀렸으면, 또는 [크게 열기]는 웹2의 상단 [+ 추가]와 같은 쓰기 창(웹 phone-widget-write.js).
 * - [사진]: 사진 고르기·카메라 → 위젯 로그인이 있으면 창을 닫고 뒤에서 정리함에 올린다(QuickPhoto). 없으면 공유 받기 길(SHARE-바로넣기).
 * - [말]: REC-말로남기기(요청 #4213) — 앱은 녹음하지 않고 폰의 받아쓰기 창(안드로이드 음성 인식, 시스템 창)을 MainActivity가 부른다.
 *   받아 쓴 글만 웹2 '말로 남기기' 창으로 넘긴다(VoiceRules). 앱에 마이크 권한은 없다(시스템 창이 듣는다).
 * [녹음] 칸은 앱 안 녹음과 함께 2026-12-09 사용자 결정으로 없앴다(녹음은 앱 밖에서만). 이미 놓인 한 칸 위젯이 저장해 둔 옛 값 "record"는
 *   모르는 값으로 읽혀(chosen = null) '선택' 칸이 되고, 누르면 고르기 창이 뜬다.
 * - 한 칸 위젯이 고른 기능은 앱 전용 공간(SharedPreferences, 백업 제외)에 위젯 번호별로 둔다. 업무 내용은 두지 않는다.
 * [업데이트] 칸(잊지 말기 app_notes 쓰기)은 사용자 결정으로 없앴다. 이미 놓인 한 칸 위젯이 저장해 둔 옛 값 "update"는 [노트]로 보여 준다(chosen).
 */
enum class WidgetAction(val id: String, val label: String) {
    TASK("task", "할 일"),
    NOTE("note", "노트"),
    PHOTO("photo", "사진"),
    VOICE("voice", "말"),
}

object WidgetActions {
    /** MainActivity가 받는 쓰기 창 동작. 종류는 EXTRA_KIND(허용 종류만 읽음). */
    const val ACTION_WRITE = "kr.or.kptu.work.action.WIDGET_WRITE"
    const val EXTRA_KIND = "kind"
    /** 한 칸 위젯이 고른 기능을 두는 앱 전용 설정 파일 이름(data_extraction_rules에서 백업 제외). */
    const val PREFS = "widget_one"

    /** 빠른 쓰기(4×1) 칸 순서: [할 일] [노트] [사진] [말]. 좁은 2×1은 앞 둘만. */
    val QUICK: List<WidgetAction> = listOf(WidgetAction.TASK, WidgetAction.NOTE, WidgetAction.PHOTO, WidgetAction.VOICE)

    /** 한 칸(1×1) 위젯을 놓을 때 고르는 목록(요청 순서). */
    val ONE_CHOICES: List<WidgetAction> = listOf(WidgetAction.NOTE, WidgetAction.TASK, WidgetAction.PHOTO, WidgetAction.VOICE)

    private val WRITE = setOf(WidgetAction.TASK, WidgetAction.NOTE)

    fun fromId(id: String?): WidgetAction? = WidgetAction.values().firstOrNull { it.id == id }

    fun isWrite(action: WidgetAction): Boolean = action in WRITE

    /** 쓰기 창 종류만 받는다(밖에서 보낸 다른 값은 무시). */
    fun writeKind(value: String?): WidgetAction? = fromId(value)?.takeIf(::isWrite)

    /** 빠른 창의 [크게 열기]·로그인 없음 넘김: 지금의 웹2 쓰기 창(MainActivity ACTION_WRITE). */
    fun bigTarget(action: WidgetAction): Target {
        require(isWrite(action))
        return Target(MAIN, ACTION_WRITE, action.id)
    }

    /** 웹2를 새로 열 때의 주소(웹이 읽고 주소에서 지운다). */
    fun writeUrl(action: WidgetAction): String {
        require(isWrite(action))
        return ShellRules.HOME + "?write=" + action.id
    }

    /** 웹2가 이미 떠 있을 때 다리로 보내는 글(화면을 다시 불러오지 않는다). */
    fun writeMessage(action: WidgetAction): String {
        require(isWrite(action))
        return "write:open:" + action.id
    }

    /** 위젯 칸이 여는 곳. 안드로이드 Intent는 이것으로만 만든다(ActionWidgets.kt). */
    data class Target(val activity: String, val action: String, val kind: String?)

    const val MAIN = "MainActivity"
    const val PHOTO_ACTIVITY = "PhotoPickActivity"
    const val ACTION_PHOTO = "kr.or.kptu.work.action.WIDGET_PHOTO"
    const val QUICK_ACTIVITY = "QuickWriteActivity"
    const val ACTION_QUICK = "kr.or.kptu.work.action.WIDGET_QUICK_WRITE"
    /** [말] 칸·아이콘 꾹 바로가기: MainActivity가 받아쓰기 창을 부르고 받은 글을 웹2에 넘긴다(VoiceRules). */
    const val ACTION_VOICE = "kr.or.kptu.work.action.WIDGET_VOICE"

    fun target(action: WidgetAction): Target = when (action) {
        WidgetAction.TASK, WidgetAction.NOTE -> Target(QUICK_ACTIVITY, ACTION_QUICK, action.id)
        WidgetAction.PHOTO -> Target(PHOTO_ACTIVITY, ACTION_PHOTO, null)
        WidgetAction.VOICE -> Target(MAIN, ACTION_VOICE, null)
    }

    /** PendingIntent 요청 번호(위젯 종류·칸마다 다르게, 오늘 위젯 10~21과 겹치지 않게). */
    fun requestCode(widget: Int, action: WidgetAction): Int = 100 + widget * 10 + action.ordinal

    fun prefKey(widgetId: Int): String = "one.$widgetId"

    /** 한 칸 위젯 설정 창의 결과: 고른 기능만, 모르는 값은 null(위젯을 놓지 않음). */
    fun chosen(value: String?): WidgetAction? =
        (if (value == LEGACY_UPDATE) WidgetAction.NOTE else fromId(value))?.takeIf { it in ONE_CHOICES }

    /** 없앤 [업데이트] 칸이 한 칸 위젯 설정에 남긴 옛 값. 아무 동작도 안 하는 칸이 되지 않게 [노트]로 읽는다. */
    const val LEGACY_UPDATE = "update"
}

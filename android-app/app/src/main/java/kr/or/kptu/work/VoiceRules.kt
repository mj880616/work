package kr.or.kptu.work

/**
 * REC-말로남기기(요청 #4213, 설계 docs/design/voice-day-record.md 가안): 폰 받아쓰기 창과 웹2 '말로 남기기' 창 사이의 규칙.
 * 안드로이드 API를 쓰지 않아 JVM 시험 대상이다.
 * - 앱은 녹음하지 않는다(2026-12-09 사용자 결정 '녹음은 앱 밖에서만'). 마이크 권한이 없고, 안드로이드 음성 인식 창(시스템 앱)이 듣고 글만 돌려준다.
 * - 시작 자리: 위젯 [말] 칸·한 칸 위젯 '말'·앱 아이콘 꾹 바로가기(MainActivity ACTION_VOICE), 웹2 홈 [말] 단추(다리 'voice:listen').
 * - 받은 글은 웹2 화면(허용 Origin 최상위 화면)에 다리 글로만 넘긴다. 주소·로그·폰 저장소에 싣지 않는다(메모리에만, 넘기면 지움).
 * - 웹 → 앱: 'voice:listen'(받아쓰기 창 열기), 'voice:done'(창을 닫음 — 위젯에서 왔으면 앱을 뒤로 보냄).
 * - 앱 → 웹: 'voice:text:<JSON 문자열>'(받아 쓴 글), 'voice:miss'(못 알아들음), 'voice:none'(받아쓰기 창이 없는 폰 — 웹은 자판으로 쓰는 같은 창을 연다).
 */
object VoiceRules {
    /** 웹뷰 사용자 에이전트에 붙이는 표시(이 판이 받아쓰기 다리를 가짐). 웹은 이 표시로 홈 [말] 단추를 그릴지 정한다. */
    const val UA = " KPTUVoice/1"
    const val LISTEN = "voice:listen"
    const val DONE = "voice:done"
    const val MISS = "voice:miss"
    const val NONE = "voice:none"
    private const val TEXT = "voice:text:"

    /** 한 번에 넘기는 글 길이 상한(웹 창도 같은 값으로 자른다). 받아쓰기 한 번은 보통 몇 문장이다. */
    const val MAX = 4000

    /** 받아쓰기 창에 넘기는 값: 한국어, 자유 말하기, 결과 하나. 창 위에 뜨는 글은 '말로 남기기' 한 줄. */
    const val LANGUAGE = "ko-KR"
    const val PROMPT = "말로 남기기"

    /** 안드로이드 RecognizerIntent 결과 번호(값만 옮김: RESULT_OK=-1, 취소=0, 못 알아들음=1, 그 밖의 오류 2~5). */
    const val RESULT_OK = -1
    const val RESULT_CANCELED = 0

    /** 글 다듬기: 줄바꿈만 남기고 다른 제어 문자를 빼고, 앞뒤 빈칸을 걷고, MAX 글자까지. */
    fun clean(text: String?): String {
        val s = (text ?: "").replace("\r\n", "\n").replace('\r', '\n')
            .map { c -> if (c == '\n' || !Character.isISOControl(c)) c else ' ' }
            .joinToString("")
            .trim()
        if (s.codePointCount(0, s.length) <= MAX) return s
        return s.substring(0, s.offsetByCodePoints(0, MAX)).trim()
    }

    /** 결과 여러 개 중 처음으로 글이 있는 것(없으면 빈 글). */
    fun pick(results: List<String?>?): String = results.orEmpty().map(::clean).firstOrNull { it.isNotEmpty() } ?: ""

    /**
     * 받아쓰기 창 결과 → 웹에 보낼 다리 글. 취소(뒤로가기로 창을 닫음)는 null(아무것도 보내지 않음).
     * 글이 있으면 voice:text, 글이 없거나 못 알아들음·오류는 voice:miss.
     */
    fun resultMessage(resultCode: Int, results: List<String?>?): String? {
        if (resultCode == RESULT_CANCELED) return null
        val text = if (resultCode == RESULT_OK) pick(results) else ""
        return if (text.isEmpty()) MISS else TEXT + ShellRules.jsonString(text)
    }

    /** 웹에 보낼 글인지(앱이 만든 모양만). */
    fun isOutgoing(message: String?): Boolean = message == MISS || message == NONE || (message?.startsWith(TEXT) == true)
}

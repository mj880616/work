package kr.or.kptu.work

import java.time.Instant
import java.time.ZoneId
import java.util.Locale

/**
 * S73-132 PHOTO-찾는말 ④(설계 docs/design/photo-search-index.md 4절, 결정 docs/design/approved/photo-search-index.md):
 * 폰 앱이 폰 안에서(ML Kit 이미지 라벨링, 앱에 묶인 기본 모델) 폰 사진에 '찾는 말'을 붙여 내 작업공간 서버 표(app_photo_words)에 낱말만 넣는다.
 * 여기는 안드로이드 없이 시험하는 규칙만 둔다: 낱말 표 읽기, 라벨 → 찾는 말 고르기(문턱·사진당 개수), 진행 위치, 서버로 보낼 줄 모양·주소 검사.
 * 사진·작은 그림은 폰 밖으로 나가지 않는다. 서버로 가는 것은 사진 열쇠(ms:<번호>)·낱말·라벨 번호·확신도·찍은 날뿐이다.
 */
object PhotoWordsRules {
    /** 겹침 무시로 넣기(①의 unique(workspace_id, source, item_key, word)). 이미 있는 줄(사람이 지운 자동 말 = 숨긴 줄 포함)은 건드리지 않는다. */
    const val URL = WidgetRules.SUPABASE + "/rest/v1/app_photo_words?on_conflict=workspace_id,source,item_key,word"
    const val PREFER = "resolution=ignore-duplicates,return=minimal"
    /** 한 번에 보내는 줄 수(설계 4-2: 200줄씩). */
    const val BATCH = 200
    /** 한 번 돌 때 볼 사진 수와 시간(WorkManager 한 번 10분 한도 안). */
    const val PER_RUN = 300
    const val RUN_MS = 8 * 60 * 1000L
    /** 서버에 한 번 보내기 전에 인식할 사진 수(이만큼씩 보내고 진행 위치를 적는다). */
    const val CHUNK = 50
    /** 인식용 작은 그림 한 변(원본은 읽지 않는다). */
    const val THUMB = 480
    const val WORD_MAX = 30
    /** 낱말 표 파일 이름(app/photo-labels/words.json — 앱 assets로 묶음, 복사 없음). */
    const val TABLE_ASSET = "words.json"

    private val CONTROL = Regex("[\\u0000-\\u001f\\u007f]")
    private val SPACES = Regex("\\s+")
    private val ITEM_KEY = Regex("^ms:\\d{1,18}$")
    private val LABEL = Regex("^mlkit:\\d{1,5}$")
    private val DAY = Regex("^\\d{4}-\\d{2}-\\d{2}$")

    /** 낱말 하나 다듬기(웹 photo-words-model.mjs tidyWord·서버 검사와 같은 규칙): 겹친 빈칸 하나로, 앞뒤 빈칸·제어 문자 없음, 1~30자. 아니면 null. */
    fun tidyWord(s: String?): String? {
        if (s == null) return null
        val w = s.replace(SPACES, " ").trim()
        return if (w.isEmpty() || CONTROL.containsMatchIn(w) || w.codePointCount(0, w.length) > WORD_MAX) null else w
    }

    // ── 낱말 표 ──

    class Table(val version: Int, val minScore: Float, val maxPerPhoto: Int, private val byEn: Map<String, String>) {
        val size get() = byEn.size
        fun ko(en: String): String? = byEn[en.trim().lowercase(Locale.ROOT)]
    }

    /** words.json 읽기. 모양이 틀리면 IllegalArgumentException(앱은 그때 아무것도 하지 않는다). */
    fun table(json: String): Table {
        val root = MiniJson.obj(MiniJson.parse(json)) ?: throw IllegalArgumentException("root")
        val version = MiniJson.num(root["version"])?.toInt() ?: throw IllegalArgumentException("version")
        val minScore = MiniJson.num(root["minScore"])?.toFloat() ?: throw IllegalArgumentException("minScore")
        val max = MiniJson.num(root["maxPerPhoto"])?.toInt() ?: throw IllegalArgumentException("maxPerPhoto")
        require(version >= 1) { "version" }
        require(minScore > 0f && minScore < 1f) { "minScore" }
        require(max in 1..5) { "maxPerPhoto" }
        val list = MiniJson.list(root["labels"]) ?: throw IllegalArgumentException("labels")
        val map = LinkedHashMap<String, String>()
        for (item in list) {
            val o = MiniJson.obj(item) ?: throw IllegalArgumentException("label")
            val en = MiniJson.str(o["en"])?.trim()?.lowercase(Locale.ROOT)
            val ko = tidyWord(MiniJson.str(o["ko"]))
            require(!en.isNullOrEmpty() && ko != null) { "entry" }
            require(map.put(en!!, ko!!) == null) { "duplicate $en" }
            MiniJson.list(o["also"])?.forEach { require(tidyWord(MiniJson.str(it)) != null) { "also" } }
        }
        require(map.isNotEmpty()) { "empty" }
        return Table(version, minScore, max, map)
    }

    // ── 라벨 → 찾는 말 ──

    /** ML Kit 라벨 하나(영어 글·모델 안 번호·확신도). */
    data class Label(val text: String, val index: Int, val score: Float)

    /** 사진 하나에 붙일 찾는 말(낱말·어디서 왔는지 'mlkit:<번호>'·확신도). */
    data class Word(val word: String, val label: String, val score: Float)

    /** 문턱 이상, 표에 있는 라벨만, 같은 낱말은 하나(확신도 높은 것), 확신도 높은 순으로 사진당 최대 개수. 표에 없는 라벨은 영어 그대로 붙이지 않는다. */
    fun words(labels: List<Label>, table: Table): List<Word> {
        val best = LinkedHashMap<String, Word>()
        for (l in labels) {
            if (l.score.isNaN() || l.score < table.minScore || l.score > 1f || l.index < 0) continue
            val ko = table.ko(l.text) ?: continue
            val prev = best[ko]
            if (prev == null || l.score > prev.score) best[ko] = Word(ko, "mlkit:" + l.index, l.score)
        }
        return best.values.sortedByDescending { it.score }.take(table.maxPerPhoto)
    }

    // ── 진행 위치(이 폰의 사진 번호 기준) ──

    /**
     * 진행 위치. 사진 번호(MediaStore _ID)는 새 사진일수록 크다.
     * - 처음 한 번 전체: 시작할 때 가장 큰 번호를 hi로 잡고, 그 아래를 최신부터 내려가며(lo = 다 본 가장 작은 번호) 끝나면 full.
     * - 그 뒤 새 사진: hi보다 큰 번호를 작은 것부터 보고 hi를 올린다.
     * 서버가 받은 뒤에만 옮긴다(다시 보내도 겹침 무시라 해가 없음). table = 낱말 표 판(바뀌면 처음부터 다시 — 새 낱말만 더해짐).
     * 이 기록은 이 폰의 사진 번호에 묶인 작업 위치라 다른 기기·서버에서는 뜻이 없다(사용자 데이터가 아님). 잃으면 다시 훑을 뿐이다.
     */
    data class Progress(val hi: Long = 0L, val lo: Long = 0L, val full: Boolean = false, val table: Int = 0) {
        val started get() = table > 0
    }

    /** 시작 전이거나 표 판이 바뀌었으면 새로 시작한다. 사진이 없으면 바로 full. */
    fun begin(ids: List<Long>, p: Progress, tableVersion: Int): Progress {
        if (p.started && p.table == tableVersion) return p
        val max = ids.maxOrNull() ?: return Progress(0L, 0L, true, tableVersion)
        return Progress(max, max + 1, false, tableVersion)
    }

    /** 이번에 볼 사진 번호: 새 사진(작은 번호부터) 먼저, 그다음 처음 전체의 남은 것(최신부터). */
    fun plan(ids: List<Long>, p: Progress, limit: Int = PER_RUN): List<Long> {
        val newer = ids.filter { it > p.hi }.sorted()
        val older = if (p.full) emptyList() else ids.filter { it < p.lo }.sortedDescending()
        return (newer + older).take(limit.coerceAtLeast(0))
    }

    /** 서버가 받은 사진 번호(plan의 앞부분)만큼 진행 위치를 옮긴다. */
    fun advance(p: Progress, done: List<Long>, ids: List<Long>): Progress {
        var hi = p.hi
        var lo = p.lo
        for (id in done) {
            if (id > p.hi) hi = maxOf(hi, id) else if (!p.full && id < p.lo) lo = minOf(lo, id)
        }
        val full = p.full || ids.none { it < lo }
        return Progress(hi, if (full) 0L else lo, full, p.table)
    }

    /** 다 본 사진 수 / 전체 사진 수(설정 줄 'n / N장'). */
    fun counted(ids: List<Long>, p: Progress): Pair<Int, Int> {
        if (!p.started) return 0 to ids.size
        val done = ids.count { it <= p.hi && (p.full || it >= p.lo) }
        return done to ids.size
    }

    fun encode(p: Progress): String = listOf(p.hi, p.lo, if (p.full) 1 else 0, p.table).joinToString(",")

    fun decode(s: String?): Progress {
        val parts = s?.split(",") ?: return Progress()
        if (parts.size != 4) return Progress()
        val n = parts.map { it.toLongOrNull() ?: return Progress() }
        if (n[0] < 0 || n[1] < 0 || n[2] !in 0..1 || n[3] !in 0..1_000_000) return Progress()
        return Progress(n[0], n[1], n[2] == 1L, n[3].toInt())
    }

    // ── 서버로 보낼 줄 ──

    data class Row(val itemKey: String, val word: String, val label: String, val score: Float, val takenDay: String?)

    fun itemKey(id: Long): String = "ms:$id"

    /** 찍은 날(폰 시간대). 모르면 null. */
    fun day(takenMs: Long, zone: ZoneId = ZoneId.systemDefault()): String? =
        if (takenMs <= 0L) null else Instant.ofEpochMilli(takenMs).atZone(zone).toLocalDate().toString()

    fun rows(id: Long, takenDay: String?, words: List<Word>): List<Row> = words.map { Row(itemKey(id), it.word, it.label, it.score, takenDay) }

    /** 줄 묶음 → JSON 배열(PostgREST 여러 줄 넣기는 모든 줄의 칸이 같아야 해서 taken_day는 null이라도 넣는다). */
    fun body(workspaceId: String, rows: List<Row>): String {
        require(WidgetRules.isUserId(workspaceId) && rows.size in 1..BATCH)
        return rows.joinToString(",", "[", "]") { r ->
            "{\"workspace_id\":" + ShellRules.jsonString(workspaceId) +
                ",\"source\":\"phone\",\"item_key\":" + ShellRules.jsonString(r.itemKey) +
                ",\"word\":" + ShellRules.jsonString(r.word) +
                ",\"origin\":\"auto\",\"label\":" + ShellRules.jsonString(r.label) +
                ",\"score\":" + String.format(Locale.ROOT, "%.3f", r.score.coerceIn(0f, 1f)) +
                ",\"taken_day\":" + (r.takenDay?.let(ShellRules::jsonString) ?: "null") + "}"
        }
    }

    private val FIELDS = setOf("workspace_id", "source", "item_key", "word", "origin", "label", "score", "taken_day")

    /**
     * 위젯 세션이 이 주소로 보내도 되는 본문인지(WidgetRules.allowedParts가 부름): 같은 작업공간의 폰 사진 자동 말 넣기만.
     * 내 말(origin=me)·숨기기(hidden_at)·다른 출처·다른 칸은 보내지 않는다(고치기·지우기는 화면만 한다).
     */
    fun allowedBody(body: String?): Boolean {
        val list = MiniJson.list(MiniJson.parse(body ?: return false)) ?: return false
        if (list.size !in 1..BATCH) return false
        var ws: String? = null
        for (item in list) {
            val o = MiniJson.obj(item) ?: return false
            if (o.keys != FIELDS) return false
            val w = MiniJson.str(o["workspace_id"])
            if (!WidgetRules.isUserId(w) || (ws != null && ws != w)) return false
            ws = w
            if (o["source"] != "phone" || o["origin"] != "auto") return false
            if (!ITEM_KEY.matches(MiniJson.str(o["item_key"]) ?: "")) return false
            val word = MiniJson.str(o["word"])
            if (word == null || tidyWord(word) != word) return false
            if (!LABEL.matches(MiniJson.str(o["label"]) ?: "")) return false
            val score = MiniJson.num(o["score"]) ?: return false
            if (score < 0.0 || score > 1.0) return false
            val day = o["taken_day"]
            if (day != null && !DAY.matches(MiniJson.str(day) ?: "")) return false
        }
        return true
    }

    /** 보내기 결과. */
    sealed class Sent {
        object Ok : Sent()
        object SignedOut : Sent()
        data class Failed(val reason: String) : Sent()
    }

    // ── 설정 줄(웹 phone-photo-words-line.js)에 보내는 상태 ──

    /** 'words:state:{…}' 글. ready = ok(만들 수 있음)·signin(위젯 로그인 필요)·access(사진 접근 허용 필요). */
    fun stateMessage(on: Boolean, ready: String, done: Int, total: Int): String {
        require(ready in setOf("ok", "signin", "access"))
        return "words:state:{\"on\":$on,\"ready\":\"$ready\",\"done\":${done.coerceAtLeast(0)},\"total\":${total.coerceAtLeast(0)}}"
    }

    /** 이 기능이 없는 판(플레이 판 = 폰 사진 보기 없음)이 보내는 글. 웹은 줄을 그리지 않는다. */
    const val NONE_MESSAGE = "words:state:none"

    /**
     * 뒤 작업 조건(설계 4-2): 배터리 부족 아님 + 인터넷 연결. 주기 6시간.
     * 충전 중·기기 쉼 조건은 두지 않는다(사용자 결정 2026-12-02 "충전 상태가 아니어도 그냥 항상 하게").
     * 한 번에 몰리지 않게 한 번 실행은 PER_RUN장·RUN_MS까지만 그대로 — 하루 최대 약 4번 × 300장.
     * PhotoWords.kt가 이 값대로 WorkManager 조건을 만든다(시험이 값을 고정).
     */
    data class Conditions(val batteryNotLow: Boolean, val network: Boolean, val periodHours: Long)

    val CONDITIONS = Conditions(batteryNotLow = true, network = true, periodHours = 6L)

    // ── 이어 하기·재시도(CC-v82: 한 번 돈 뒤 6시간을 그냥 기다려 늘다가 멈추던 문제) ──

    /** 이어 하기 작업 이름(한 번짜리, 한 번에 하나). 6시간 주기 작업 'photo-words'와 별개다. */
    const val MORE_WORK = "photo-words-more"
    /** 남은 사진이 있으면 이만큼 뒤에 바로 이어 한다(분). */
    const val MORE_DELAY_MIN = 1L
    /** 실패 뒤 다시 시도 간격의 시작(분, 지수로 늘어난다). */
    const val BACKOFF_MIN = 5L

    /** 한 번 돈 끝 모양. */
    enum class End {
        /** 스위치 꺼짐·낱말 표 못 읽음·사진 접근/로그인 필요: 사용자가 앱에서 고쳐야 풀린다(앱을 열면 다시 건다). */
        Blocked,
        /** 사진 목록을 못 읽음: 잠깐 문제일 수 있어 다시 시도. */
        ListFailed,
        /** 서버 저장 실패(서버·인터넷): 다시 시도. */
        SendFailed,
        /** 로그인 풀림: 사용자가 로그인해야 풀린다. */
        SignedOut,
        /** 이번 몫을 마쳤고 볼 사진이 더 없다. */
        Finished,
        /** 이번 몫(장수·시간 한도)을 마쳤고 볼 사진이 남았다. */
        Leftover,
    }

    /** verdict: Success = 이번 실행은 정상 끝, Retry = 조금 뒤(지수 간격) 다시. chain = 바로 이어 하는 한 번짜리 작업을 건다. */
    enum class Verdict { Success, Retry }
    data class Decision(val verdict: Verdict, val chain: Boolean)

    /** 끝 모양 → 다음 일. 남았으면 반드시 이어 하기가 걸리고, 일시 실패는 반드시 다시 시도로 이어진다. */
    fun decide(end: End): Decision = when (end) {
        End.Blocked, End.SignedOut, End.Finished -> Decision(Verdict.Success, false)
        End.ListFailed, End.SendFailed -> Decision(Verdict.Retry, false)
        End.Leftover -> Decision(Verdict.Success, true)
    }

    /** 이번 실행 뒤 끝 모양: 못 보낸 것이 있으면 실패, 아니면 남은 사진이 있는지로. */
    fun endOf(sent: Sent?, ids: List<Long>, p: Progress): End = when (sent) {
        is Sent.Failed -> End.SendFailed
        Sent.SignedOut -> End.SignedOut
        else -> if (plan(ids, p, 1).isEmpty()) End.Finished else End.Leftover
    }
}

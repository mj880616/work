package kr.or.kptu.work

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Locale

/**
 * PHO5 ⑤(요청 #4092 ④, 설계 docs/design/photo-similar-words.md, DB 20261211230000_photo_looks): 생김새가 닮은 폰 사진 찾기 규칙.
 * 안드로이드 없이 시험하는 부분만 둔다: 사진 뜻 숫자 묶음 ↔ float16 글(서버 bytea)·폰 사본(8비트), 닮은 사진 고르기(코사인·문턱·상위 N),
 * 이번에 볼 사진, 서버 주소·보낼 줄 모양·허용 검사, 폰 사본 파일 모양.
 * - 숫자 묶음은 자동 찾는 말을 고를 때 이미 만드는 SigLIP 2 사진 숫자 묶음 그대로다(새 모델·새 비용 없음 — 결정 1 (가)).
 * - 서버에는 숫자 묶음(app_photo_looks, 결정 3 (나): 앱을 다시 깔아도 이어지게)과 닮은 사진 줄(app_photo_alikes)만 간다. 사진은 폰 밖으로 안 나간다.
 * - 닮음 계산은 폰에서만(서버는 계산하지 않음 — 확장 없음). 로그에 숫자 묶음·열쇠를 남기지 않는다.
 */
object PhotoLooksRules {
    /** 사진마다 적는 닮은 사진 수(설계 4절: 최대 10장). */
    const val MAX_ALIKES = 10
    /** 닮음 점수 문턱(코사인). 설계 5절: 처음은 높게(0.85 안팎) — 사용자가 ✕를 많이 누르면 올린다 [추정, 실기기로 다시 정함]. */
    const val THRESHOLD = 0.85f
    /** 한 번 돌 때 숫자 묶음을 새로 만들 사진 수(찾는 말 훑기와 같은 몫). */
    const val PER_RUN = 300
    /** 서버에 한 번 보내는 사진 수(숫자 묶음 1장 ≈ 3KB 글 → 50장 ≈ 150KB). */
    const val BATCH = 50
    /** 서버에서 숫자 묶음을 받아 올 때 한 쪽 줄 수(답 2MB 한도 안: 300 × 약 3KB). */
    const val PAGE = 300
    /** 받아 오는 쪽 수 상한(300 × 200 = 6만 장). */
    const val MAX_PAGES = 200
    const val DIM_MAX = 4096
    const val KIND = "look"

    private const val REST = WidgetRules.SUPABASE + "/rest/v1/"
    /** 숫자 묶음 넣기: 겹침 무시(같은 작업공간·사진·모델 판은 한 줄). */
    const val LOOKS_URL = REST + "app_photo_looks?on_conflict=workspace_id,source,item_key,model_ver"
    /** 닮은 사진 넣기(다시 계산하면 그 사진들의 줄을 먼저 지운다 — 고치기 권한 없음). */
    const val ALIKES_URL = REST + "app_photo_alikes"
    const val PREFER_IGNORE = "resolution=ignore-duplicates,return=minimal"
    const val PREFER_MINIMAL = "return=minimal"

    private val VER = Regex("^clip:\\d{1,4}$")
    private val ITEM_KEY = Regex("^ms:\\d{1,18}$")
    private val UUID = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
    private val VEC = Regex("^\\\\x(?:[0-9a-f]{4}){1,4096}$")
    private val UUID_PART = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
    private val READ = Regex(
        "^" + Regex.escape(REST) + "app_photo_looks\\?workspace_id=eq\\.$UUID_PART&source=eq\\.phone&model_ver=eq\\.clip:\\d{1,4}" +
            "&select=item_key,vec&order=item_key\\.asc&limit=$PAGE&offset=\\d{1,7}$",
    )
    private val PRUNE = Regex("^" + Regex.escape(REST) + "app_photo_looks\\?workspace_id=eq\\.$UUID_PART&source=eq\\.phone&model_ver=neq\\.clip:\\d{1,4}$")
    private val CLEAR = Regex(
        "^" + Regex.escape(REST) + "app_photo_alikes\\?workspace_id=eq\\.$UUID_PART&source=eq\\.phone&kind=eq\\.look" +
            "&item_key=in\\.\\(ms:\\d{1,18}(?:,ms:\\d{1,18}){0,${BATCH - 1}}\\)$",
    )

    fun modelVer(scanVersion: Int): String {
        require(scanVersion in 1..9999)
        return "clip:$scanVersion"
    }

    fun itemKey(id: Long): String = PhotoWordsRules.itemKey(id)

    private fun idOf(key: String?): Long? = if (key != null && ITEM_KEY.matches(key)) key.substring(3).toLongOrNull() else null

    // ── 숫자 묶음 ↔ 글·폰 사본 ──

    /** float → float16 비트(가장 가까운 값으로 반올림, 넘치면 무한). */
    fun floatToHalf(f: Float): Int {
        val bits = java.lang.Float.floatToIntBits(f)
        val sign = (bits ushr 16) and 0x8000
        val exp = (bits ushr 23) and 0xff
        val mant = bits and 0x7fffff
        if (exp == 0xff) return sign or 0x7c00 or (if (mant != 0) 0x200 else 0)
        val e = exp - 127 + 15
        if (e >= 0x1f) return sign or 0x7c00
        if (e <= 0) {
            if (e < -10) return sign
            val m = mant or 0x800000
            val shift = 14 - e
            var h = m shr shift
            if ((m shr (shift - 1)) and 1 == 1) h += 1
            return sign or h
        }
        var h = sign or (e shl 10) or (mant shr 13)
        if ((mant shr 12) and 1 == 1) h += 1
        return h
    }

    /** 길이 1로 맞춘 사본. 길이가 0이거나 숫자가 아니면 null. */
    fun unit(v: FloatArray): FloatArray? {
        if (v.isEmpty() || v.size > DIM_MAX) return null
        var s = 0.0
        for (x in v) {
            if (!x.isFinite()) return null
            s += x.toDouble() * x
        }
        val n = kotlin.math.sqrt(s).toFloat()
        if (!(n > 0f) || !n.isFinite()) return null
        return FloatArray(v.size) { v[it] / n }
    }

    /** 서버 bytea 글(\x + float16 작은 끝 먼저 16진수). 숫자 묶음은 길이 1로 맞춰 적는다. */
    fun encodeVec(v: FloatArray): String? {
        val u = unit(v) ?: return null
        val sb = StringBuilder(2 + u.size * 4)
        sb.append("\\x")
        for (x in u) {
            val h = floatToHalf(x)
            sb.append(String.format(Locale.ROOT, "%02x%02x", h and 0xff, (h shr 8) and 0xff))
        }
        return sb.toString()
    }

    /** 서버 답의 bytea 글 → 숫자 묶음(길이 1). 모양·차원이 다르면 null. */
    fun decodeVec(s: String?, dim: Int): FloatArray? {
        if (s == null || dim !in 1..DIM_MAX || s.length != 2 + dim * 4 || !VEC.matches(s)) return null
        val out = FloatArray(dim)
        for (i in 0 until dim) {
            val o = 2 + i * 4
            val lo = s.substring(o, o + 2).toInt(16)
            val hi = s.substring(o + 2, o + 4).toInt(16)
            out[i] = PhotoClipRules.halfToFloat(lo or (hi shl 8))
        }
        return unit(out)
    }

    /** 폰 사본(비교용): 길이 1 숫자 묶음 × 127을 8비트로. */
    fun quantize(v: FloatArray): ByteArray? {
        val u = unit(v) ?: return null
        return ByteArray(u.size) { kotlin.math.round(u[it] * 127f).coerceIn(-127f, 127f).toInt().toByte() }
    }

    // ── 폰 사본(이 폰 사진 번호 → 8비트 숫자 묶음) ──

    data class Alike(val id: Long, val score: Float)

    /**
     * 폰 사본. 같은 모델 판(ver)·같은 차원만 담는다. 비교는 8비트 곱의 합 ÷ 127²(≈ 코사인).
     * 서버 값의 사본일 뿐이라(지워도 서버에서 다시 받거나 다시 만든다) 앱 전용 저장소(백업 제외)에 둔다.
     */
    class Store(val ver: String, val dim: Int) {
        private var ids = LongArray(64)
        private var data = ByteArray(64 * dim)
        private val at = HashMap<Long, Int>()
        var size = 0
            private set

        init {
            require(VER.matches(ver) && dim in 1..DIM_MAX)
        }

        fun has(id: Long) = id in at

        fun put(id: Long, q: ByteArray) {
            require(q.size == dim)
            val i = at[id] ?: run {
                if (size == ids.size) {
                    ids = ids.copyOf(size * 2)
                    data = data.copyOf(size * 2 * dim)
                }
                at[id] = size
                ids[size] = id
                size++
                size - 1
            }
            System.arraycopy(q, 0, data, i * dim, dim)
        }

        /** 폰에 없는 사진(지워짐)을 뺀다. 뺀 수. */
        fun retain(keep: Set<Long>): Int {
            var w = 0
            var dropped = 0
            for (r in 0 until size) {
                val id = ids[r]
                if (id !in keep) {
                    dropped++
                    continue
                }
                if (w != r) {
                    ids[w] = id
                    System.arraycopy(data, r * dim, data, w * dim, dim)
                }
                w++
            }
            if (dropped > 0) {
                size = w
                at.clear()
                for (i in 0 until size) at[ids[i]] = i
            }
            return dropped
        }

        /** 서버가 받지 않은 묶음을 뺀다(다음에 다시 만든다). */
        fun drop(gone: Collection<Long>): Int {
            if (gone.isEmpty()) return 0
            val g = gone.toHashSet()
            val keep = HashSet<Long>(size)
            for (i in 0 until size) if (ids[i] !in g) keep += ids[i]
            return retain(keep)
        }

        fun vector(id: Long): ByteArray? = at[id]?.let { data.copyOfRange(it * dim, it * dim + dim) }

        /** q와 가장 닮은 사진(자기 자신 빼고), 문턱 이상, 점수 높은 순 max장. */
        fun top(q: ByteArray, self: Long, max: Int = MAX_ALIKES, threshold: Float = THRESHOLD): List<Alike> {
            require(q.size == dim)
            if (max <= 0) return emptyList()
            val best = ArrayList<Alike>(max + 1)
            for (r in 0 until size) {
                val id = ids[r]
                if (id == self) continue
                var dot = 0
                val off = r * dim
                for (k in 0 until dim) dot += q[k] * data[off + k]
                val score = (dot / (127f * 127f)).coerceIn(0f, 1f)
                if (score < threshold) continue
                if (best.size == max && score <= best[max - 1].score) continue
                var i = best.size
                while (i > 0 && best[i - 1].score < score) i--
                best.add(i, Alike(id, score))
                if (best.size > max) best.removeAt(max)
            }
            return best
        }

        /** 파일 모양: "PLK1" · 판 길이(1바이트) · 판 · 차원(int) · 수(int) · [번호(long) · 8비트 dim개]… (큰 끝 먼저). */
        fun encode(): ByteArray {
            val v = ver.toByteArray(Charsets.US_ASCII)
            val b = ByteBuffer.allocate(4 + 1 + v.size + 8 + size * (8 + dim)).order(ByteOrder.BIG_ENDIAN)
            b.put(MAGIC).put(v.size.toByte()).put(v).putInt(dim).putInt(size)
            for (i in 0 until size) {
                b.putLong(ids[i])
                b.put(data, i * dim, dim)
            }
            return b.array()
        }

        companion object {
            private val MAGIC = "PLK1".toByteArray(Charsets.US_ASCII)

            /** 파일 → 사본. 모양이 틀리면 null(그때는 서버에서 다시 받는다). */
            fun decode(bytes: ByteArray?): Store? {
                if (bytes == null || bytes.size < 13) return null
                return try {
                    val b = ByteBuffer.wrap(bytes).order(ByteOrder.BIG_ENDIAN)
                    val m = ByteArray(4).also { b.get(it) }
                    if (!m.contentEquals(MAGIC)) return null
                    val vl = b.get().toInt() and 0xff
                    if (vl !in 1..20) return null
                    val ver = String(ByteArray(vl).also { b.get(it) }, Charsets.US_ASCII)
                    val dim = b.int
                    val n = b.int
                    if (!VER.matches(ver) || dim !in 1..DIM_MAX || n < 0 || b.remaining().toLong() != n.toLong() * (8 + dim)) return null
                    val s = Store(ver, dim)
                    val q = ByteArray(dim)
                    repeat(n) {
                        val id = b.long
                        b.get(q)
                        if (id >= 0) s.put(id, q)
                    }
                    s
                } catch (_: RuntimeException) {
                    null
                }
            }
        }
    }

    /** 이번에 숫자 묶음을 만들 사진: 사본에 없는 사진, 새 사진(큰 번호)부터 limit장. */
    fun plan(ids: List<Long>, store: Store, limit: Int = PER_RUN): List<Long> =
        ids.filter { !store.has(it) }.sortedDescending().take(limit.coerceAtLeast(0))

    // ── 서버 주소·줄 ──

    fun readUrl(workspaceId: String, ver: String, offset: Int): String {
        require(UUID.matches(workspaceId) && VER.matches(ver) && offset in 0..9_999_999)
        return REST + "app_photo_looks?workspace_id=eq.$workspaceId&source=eq.phone&model_ver=eq.$ver&select=item_key,vec&order=item_key.asc&limit=$PAGE&offset=$offset"
    }

    fun isReadUrl(url: String) = READ.matches(url)

    /** 모델 판이 바뀌면 옛 판 숫자 묶음을 지운다(내 작업공간·폰 사진만). */
    fun pruneUrl(workspaceId: String, ver: String): String {
        require(UUID.matches(workspaceId) && VER.matches(ver))
        return REST + "app_photo_looks?workspace_id=eq.$workspaceId&source=eq.phone&model_ver=neq.$ver"
    }

    fun isPruneUrl(url: String) = PRUNE.matches(url)

    /** 다시 계산한 사진들의 닮은 사진 줄 지우기(내 작업공간·폰 사진·look 종류·그 사진들만, 최대 BATCH장). */
    fun clearUrl(workspaceId: String, ids: List<Long>): String {
        require(UUID.matches(workspaceId) && ids.size in 1..BATCH && ids.all { it >= 0 })
        return REST + "app_photo_alikes?workspace_id=eq.$workspaceId&source=eq.phone&kind=eq.look&item_key=in.(" + ids.joinToString(",") { itemKey(it) } + ")"
    }

    fun isClearUrl(url: String) = CLEAR.matches(url)

    /** 받아 온 한 쪽: 쓸 줄(번호, 숫자 묶음)과 받은 줄 수(PAGE보다 적으면 마지막 쪽). */
    class Page(val rows: List<Pair<Long, FloatArray>>, val count: Int)

    /** 받아 온 한 쪽 → 줄. 모양이 틀린 줄(다른 차원 등)은 버린다. 답 자체가 배열이 아니면 null. */
    fun readPage(body: String?, dim: Int): Page? {
        val list = MiniJson.list(MiniJson.parse(body)) ?: return null
        val out = ArrayList<Pair<Long, FloatArray>>(list.size)
        for (o in list) {
            val m = MiniJson.obj(o) ?: continue
            val id = idOf(MiniJson.str(m["item_key"])) ?: continue
            val v = decodeVec(MiniJson.str(m["vec"]), dim) ?: continue
            out += id to v
        }
        return Page(out, list.size)
    }

    data class Look(val id: Long, val vec: String)

    fun looksBody(workspaceId: String, ver: String, rows: List<Look>): String {
        require(UUID.matches(workspaceId) && VER.matches(ver) && rows.size in 1..BATCH)
        return rows.joinToString(",", "[", "]") { r ->
            require(VEC.matches(r.vec))
            "{\"workspace_id\":" + ShellRules.jsonString(workspaceId) + ",\"source\":\"phone\",\"item_key\":" + ShellRules.jsonString(itemKey(r.id)) +
                ",\"model_ver\":" + ShellRules.jsonString(ver) + ",\"vec\":" + ShellRules.jsonString(r.vec) + "}"
        }
    }

    private val LOOK_FIELDS = setOf("workspace_id", "source", "item_key", "model_ver", "vec")

    /** 숫자 묶음 줄 모양 검사(위젯 세션이 보내도 되는 것만): 한 작업공간, 폰 사진, 정해진 칸, 판·bytea 모양. */
    fun allowedLooksBody(body: String?): Boolean {
        val list = MiniJson.list(MiniJson.parse(body ?: return false)) ?: return false
        if (list.size !in 1..BATCH) return false
        var ws: String? = null
        for (item in list) {
            val o = MiniJson.obj(item) ?: return false
            if (o.keys != LOOK_FIELDS) return false
            val w = MiniJson.str(o["workspace_id"])
            if (w == null || !UUID.matches(w) || (ws != null && ws != w)) return false
            ws = w
            if (o["source"] != "phone" || idOf(MiniJson.str(o["item_key"])) == null) return false
            if (!VER.matches(MiniJson.str(o["model_ver"]) ?: "") || !VEC.matches(MiniJson.str(o["vec"]) ?: "")) return false
        }
        return true
    }

    fun alikesBody(workspaceId: String, ver: String, rows: Map<Long, List<Alike>>): String {
        require(UUID.matches(workspaceId) && VER.matches(ver))
        val flat = rows.flatMap { (id, list) -> list.take(MAX_ALIKES).filter { it.id != id }.map { id to it } }
        require(flat.size in 1..BATCH * MAX_ALIKES)
        return flat.joinToString(",", "[", "]") { (id, a) ->
            "{\"workspace_id\":" + ShellRules.jsonString(workspaceId) + ",\"source\":\"phone\",\"item_key\":" + ShellRules.jsonString(itemKey(id)) +
                ",\"kind\":\"$KIND\",\"other_source\":\"phone\",\"other_key\":" + ShellRules.jsonString(itemKey(a.id)) +
                ",\"score\":" + String.format(Locale.ROOT, "%.4f", a.score.coerceIn(0f, 1f)) + ",\"model_ver\":" + ShellRules.jsonString(ver) + "}"
        }
    }

    private val ALIKE_FIELDS = setOf("workspace_id", "source", "item_key", "kind", "other_source", "other_key", "score", "model_ver")

    /** 닮은 사진 줄 모양 검사: 한 작업공간, 폰 사진끼리, look 종류, 자기 자신 아님, 점수 0~1, 사진마다 MAX_ALIKES장까지. */
    fun allowedAlikesBody(body: String?): Boolean {
        val list = MiniJson.list(MiniJson.parse(body ?: return false)) ?: return false
        if (list.size !in 1..BATCH * MAX_ALIKES) return false
        var ws: String? = null
        val per = HashMap<String, Int>()
        for (item in list) {
            val o = MiniJson.obj(item) ?: return false
            if (o.keys != ALIKE_FIELDS) return false
            val w = MiniJson.str(o["workspace_id"])
            if (w == null || !UUID.matches(w) || (ws != null && ws != w)) return false
            ws = w
            if (o["source"] != "phone" || o["other_source"] != "phone" || o["kind"] != KIND) return false
            val key = MiniJson.str(o["item_key"])
            val other = MiniJson.str(o["other_key"])
            if (idOf(key) == null || idOf(other) == null || key == other) return false
            val score = MiniJson.num(o["score"]) ?: return false
            if (!(score >= 0.0 && score <= 1.0)) return false
            if (!VER.matches(MiniJson.str(o["model_ver"]) ?: "")) return false
            val n = (per[key!!] ?: 0) + 1
            if (n > MAX_ALIKES) return false
            per[key] = n
        }
        return per.size <= BATCH
    }

    /** 서버 표가 아직 없음(PostgREST 404 — DB 적용 전). 그때는 이 기능만 쉬고 다시 시도로 몰지 않는다. */
    fun missingTable(sent: PhotoWordsRules.Sent): Boolean = sent is PhotoWordsRules.Sent.Failed && sent.reason == "http_404"

    /** 한 번 돈 끝 모양 합치기(찾는 말 → 닮은 사진 순서로 돔): 서버 실패·로그인 풀림이 먼저, 어느 쪽이든 남았으면 이어 하기. */
    fun combine(words: PhotoWordsRules.End, looks: PhotoWordsRules.End): PhotoWordsRules.End = when {
        looks == PhotoWordsRules.End.SignedOut || words == PhotoWordsRules.End.SignedOut -> PhotoWordsRules.End.SignedOut
        looks == PhotoWordsRules.End.SendFailed || words == PhotoWordsRules.End.SendFailed -> PhotoWordsRules.End.SendFailed
        words == PhotoWordsRules.End.Leftover || looks == PhotoWordsRules.End.Leftover -> PhotoWordsRules.End.Leftover
        else -> PhotoWordsRules.End.Finished
    }

    /** 위젯 세션이 이 기능으로 보내도 되는 요청인지(WidgetRules.allowed가 부름). */
    fun allowed(method: String, url: String): Boolean = when (method) {
        "GET" -> isReadUrl(url)
        "POST" -> url == LOOKS_URL || url == ALIKES_URL
        "DELETE" -> isClearUrl(url) || isPruneUrl(url)
        else -> false
    }

    /** 본문 모양 검사(WidgetRules.allowedParts가 부름). 이 기능의 주소가 아니면 null(다른 검사에 맡김). */
    fun allowedBody(method: String, url: String, body: String?): Boolean? = when {
        url == LOOKS_URL -> method == "POST" && allowedLooksBody(body)
        url == ALIKES_URL -> method == "POST" && allowedAlikesBody(body)
        isClearUrl(url) || isPruneUrl(url) -> method == "DELETE" && body == null
        isReadUrl(url) -> method == "GET" && body == null
        else -> null
    }
}
